"""Развивающие игры в Telegram-боте Synapse.

Раздел устроен честно: здесь только задания из когнитивной психологии,
для которых есть исследования *тренировочного эффекта* (near transfer):

* «Память слов» — активное припоминание (эффект тестирования):
  Roediger & Karpicke, 2006; Karpicke & Roediger, 2008.
* «N-back 2» — рабочая память: Jaeggi et al., 2008; Owen et al., 2010.
  Перенос на общий интеллект спорен, поэтому его никто не обещает.
* «Цвета Струпа» — тормозный контроль и избирательное внимание:
  Stroop, 1935; MacLeod, 1991.
* «Счёт» — беглость арифметики; перенос на другие навыки ограничен.

Состояние игр живёт в памяти процесса (без БД): это короткие тренировки
на 1–2 минуты. Сессия истекает через 20 минут.
"""

from __future__ import annotations

import random
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from aiogram import F, Router, types
from aiogram.enums import ParseMode
from aiogram.filters import Command
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup

router = Router()

SESSION_TTL = 20 * 60
LOCK = threading.Lock()
SESSIONS: Dict[int, Dict[str, Any]] = {}

# Слова для тренировки памяти: простые существительные в именительном падеже.
WORD_BANK: Tuple[str, ...] = (
    "берег", "ветер", "город", "дверь", "жизнь", "звонок", "замок",
    "картина", "книга", "компас", "корабль", "лес", "мост", "музыка",
    "небо", "облако", "огонь", "озеро", "окно", "остров", "поезд",
    "поле", "праздник", "птица", "работа", "река", "рынок", "сад",
    "свет", "север", "снег", "солнце", "стол", "строка", "тетрадь",
    "тишина", "торт", "улица", "утро", "цветок",
)

NBACK_LETTERS: Tuple[str, ...] = ("К", "Л", "М", "Н", "Р", "С")

# (эмодзи-квадрат, название цвета)
COLORS: Tuple[Tuple[str, str], ...] = (
    ("🔴", "красный"),
    ("🔵", "синий"),
    ("🟢", "зелёный"),
    ("🟡", "жёлтый"),
)

GAMES: Dict[str, Dict[str, str]] = {
    "memory": {
        "title": "🧠 Память слов",
        "label": "Память слов",
        "what": "Показываю 6 слов, потом ты вспоминаешь их по памяти "
                "и пишешь в чат. Порядок не важен.",
        "science": "Активное припоминание (эффект тестирования): повторное "
                   "извлечение слов из памяти укрепляет запоминание лучше, "
                   "чем повторное чтение (Roediger & Karpicke, 2006; "
                   "Karpicke & Roediger, 2008).",
        "limit": "Это тренировка удержания конкретного списка, а не "
                 "«прокачка памяти вообще».",
    },
    "nback": {
        "title": "🔁 N-back 2",
        "label": "N-back 2",
        "what": "Идут 12 букв. На каждой, начиная с третьей, решаешь: "
                "совпадает ли она с буквой два шага назад.",
        "science": "Рабочая память: тренировка n-back улучшает выполнение "
                   "самой задачи и близких тестов рабочей памяти "
                   "(Jaeggi et al., 2008; Owen et al., 2010).",
        "limit": "Перенос на общий интеллект обсуждается в исследованиях и "
                 "не гарантирован — обещать «+IQ» не буду.",
    },
    "stroop": {
        "title": "🎨 Цвета Струпа",
        "label": "Цвета Струпа",
        "what": "Видишь цветной квадрат и слово, называющее другой цвет. "
                "Нужно нажать цвет квадрата, а не прочитать слово.",
        "science": "Задача Струпа измеряет тормозный контроль и "
                   "избирательное внимание: нужно подавить автоматическое "
                   "чтение (Stroop, 1935; MacLeod, 1991).",
        "limit": "Практика улучшает выполнение конфликтных проб и близкие "
                 "задачи контроля внимания; это не тренировка «воли вообще».",
    },
    "math": {
        "title": "🔢 Счёт",
        "label": "Счёт",
        "what": "10 коротких примеров на сложение, вычитание и умножение. "
                "Выбери верный ответ из четырёх.",
        "science": "Регулярная практика арифметики улучшает скорость и "
                   "точность вычислений — беглость счёта.",
        "limit": "Перенос на общие способности ограничен; это тренажёр "
                 "конкретного навыка.",
    },
}


# ---------------------------------------------------------------------------
# Чистая логика (тестируется без Telegram)
# ---------------------------------------------------------------------------

def _rng(rng: Optional[random.Random]) -> random.Random:
    return rng if rng is not None else random


def _cool(word: str) -> str:
    return word.lower().replace("ё", "е")


def make_memory_round(rng: Optional[random.Random] = None) -> Tuple[List[str], List[str]]:
    """Возвращает (слова для запоминания, отвлекающие слова)."""
    r = _rng(rng)
    words = r.sample(WORD_BANK, 6)
    rest = [w for w in WORD_BANK if w not in words]
    lures = r.sample(rest, 4)
    return words, lures


def normalize_tokens(text: str) -> List[str]:
    low = _cool(text or "")
    return re.findall(r"[а-яa-z0-9]+", low)


def grade_recall(words: List[str], text: str) -> Tuple[List[str], List[str]]:
    """Возвращает (вспомненные, пропущенные). Порядок ввода не важен."""
    tokens = set(normalize_tokens(text))
    pairs = [(w, _cool(w)) for w in words]
    hits = [w for w, norm in pairs if norm in tokens]
    missed = [w for w, norm in pairs if norm not in tokens]
    return hits, missed


def make_nback_sequence(
    length: int = 12, rng: Optional[random.Random] = None
) -> List[str]:
    r = _rng(rng)
    seq = [r.choice(NBACK_LETTERS) for _ in range(max(2, length))]
    # Гарантируем хотя бы три совпадения на оцениваемых позициях 2..n-1.
    positions = list(range(2, len(seq)))
    r.shuffle(positions)
    for i in positions[:3]:
        seq[i] = seq[i - 2]
    return seq


def nback_is_match(seq: List[str], index: int) -> bool:
    if index < 2 or index >= len(seq):
        return False
    return seq[index] == seq[index - 2]


def make_stroop_trials(
    count: int = 10, rng: Optional[random.Random] = None
) -> List[Tuple[int, int]]:
    """Возвращает пары (индекс слова, индекс цвета квадрата)."""
    r = _rng(rng)
    count = max(1, count)
    incongruent_count = int(round(count * 0.8))
    incongruent_count = max(0, min(count, incongruent_count))
    trials: List[Tuple[int, int]] = []
    for _ in range(incongruent_count):
        word = r.randrange(len(COLORS))
        ink = r.choice([i for i in range(len(COLORS)) if i != word])
        trials.append((word, ink))
    for _ in range(count - incongruent_count):
        word = r.randrange(len(COLORS))
        trials.append((word, word))
    r.shuffle(trials)
    return trials


def make_math_trials(
    count: int = 10, rng: Optional[random.Random] = None
) -> List[Dict[str, Any]]:
    r = _rng(rng)
    trials: List[Dict[str, Any]] = []
    for _ in range(max(1, count)):
        kind = r.choice(("+", "-", "×"))
        if kind == "+":
            a = r.randint(12, 49)
            b = r.randint(12, 49)
            answer = a + b
            question = f"{a} + {b}"
        elif kind == "-":
            a = r.randint(30, 99)
            b = r.randint(11, min(40, a - 10))
            answer = a - b
            question = f"{a} − {b}"
        else:
            a = r.randint(2, 9)
            b = r.randint(2, 9)
            answer = a * b
            question = f"{a} × {b}"
        options = {answer}
        while len(options) < 4:
            delta = r.choice(
                (-9, -8, -7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
            )
            candidate = answer + delta
            if candidate > 0:
                options.add(candidate)
        option_list = list(options)
        r.shuffle(option_list)
        trials.append(
            {"q": question, "answer": answer, "options": option_list}
        )
    return trials


# ---------------------------------------------------------------------------
# Хранилище сессий
# ---------------------------------------------------------------------------

def _now() -> float:
    return time.time()


def _prune_locked() -> None:
    if len(SESSIONS) < 2000:
        return
    cutoff = _now() - SESSION_TTL
    stale = [uid for uid, s in SESSIONS.items() if s.get("ts", 0) < cutoff]
    for uid in stale:
        SESSIONS.pop(uid, None)


def get_session(uid: int) -> Optional[Dict[str, Any]]:
    with LOCK:
        s = SESSIONS.get(uid)
        if s and _now() - float(s.get("ts", 0)) > SESSION_TTL:
            SESSIONS.pop(uid, None)
            return None
        return s


def set_session(uid: int, session: Dict[str, Any]) -> None:
    session["ts"] = _now()
    with LOCK:
        _prune_locked()
        SESSIONS[uid] = session


def clear_session(uid: int, game: Optional[str] = None) -> None:
    with LOCK:
        if game is None:
            SESSIONS.pop(uid, None)
        elif SESSIONS.get(uid, {}).get("game") == game:
            SESSIONS.pop(uid, None)


# ---------------------------------------------------------------------------
# Тексты и клавиатуры
# ---------------------------------------------------------------------------

def menu_text() -> str:
    return (
        "🎮 <b>Развивающие игры</b>\n\n"
        "Это не «нейротренажёры» с обещанием +30 IQ. Здесь — задания "
        "из когнитивной психологии, у которых есть исследования тренировочного "
        "эффекта:\n\n"
        "• <b>Память слов</b> — активное припоминание.\n"
        "• <b>N-back 2</b> — рабочая память.\n"
        "• <b>Цвета Струпа</b> — тормозный контроль и внимание.\n"
        "• <b>Счёт</b> — беглость арифметики.\n\n"
        "Что доказано: улучшение в самих задачах и близких навыках "
        "(near transfer). «Общий IQ» от таких игр <b>не доказан</b> — "
        "поэтому не обещаю.\n\n"
        "Каждая игра занимает 1–2 минуты. Выбирай:"
    )


def menu_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text=GAMES["memory"]["title"], callback_data="game:start:memory"
                ),
                InlineKeyboardButton(
                    text=GAMES["nback"]["title"], callback_data="game:start:nback"
                ),
            ],
            [
                InlineKeyboardButton(
                    text=GAMES["stroop"]["title"], callback_data="game:start:stroop"
                ),
                InlineKeyboardButton(
                    text=GAMES["math"]["title"], callback_data="game:start:math"
                ),
            ],
            [
                InlineKeyboardButton(
                    text="ℹ️ Что доказано и что нет", callback_data="game:science"
                )
            ],
            [InlineKeyboardButton(text="⬅️ Все команды", callback_data="help")],
        ]
    )


def science_text() -> str:
    return (
        "<b>Что доказано, а что нет</b>\n\n"
        "• <b>Память слов</b> — эффект тестирования: активное припоминание "
        "повышает удержание материала (Roediger &amp; Karpicke, 2006; "
        "Karpicke &amp; Roediger, 2008).\n"
        "• <b>N-back 2</b> — тренирует выполнение n-back и близкие задачи "
        "рабочей памяти (Jaeggi et al., 2008; Owen et al., 2010). Перенос "
        "на общий интеллект спорен и не гарантирован.\n"
        "• <b>Цвета Струпа</b> — задача на тормозный контроль: практика "
        "улучшает выполнение конфликтных проб (Stroop, 1935; MacLeod, 1991).\n"
        "• <b>Счёт</b> — тренирует беглость арифметики; перенос на другие "
        "навыки ограничен.\n\n"
        "<b>Честно:</b> это тренировка конкретных когнитивных задач "
        "(near transfer), а не «прокачка мозга вообще». Для памяти и внимания "
        "сон, движение и регулярность важнее любой игры."
    )


def intro_text(key: str) -> Optional[str]:
    g = GAMES.get(key)
    if not g:
        return None
    return (
        f"{g['title']}\n\n"
        f"<b>Что делаем:</b> {g['what']}\n\n"
        f"<b>Почему это работает:</b> {g['science']}\n\n"
        f"<b>Границы:</b> {g['limit']}"
    )


def intro_kb(key: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="▶️ Начать", callback_data=f"game:begin:{key}"
                )
            ],
            [InlineKeyboardButton(text="⬅️ К играм", callback_data="games")],
        ]
    )


def _expired_kb(key: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="▶️ Начать заново", callback_data=f"game:begin:{key}"
                )
            ],
            [InlineKeyboardButton(text="⬅️ К играм", callback_data="games")],
        ]
    )


def _done_kb(key: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="🔁 Ещё раз", callback_data=f"game:begin:{key}"
                )
            ],
            [InlineKeyboardButton(text="🎮 Другие игры", callback_data="games")],
        ]
    )


async def _show(callback: CallbackQuery, text: str, kb: InlineKeyboardMarkup) -> None:
    if not callback.message:
        return
    try:
        await callback.message.edit_text(
            text, parse_mode=ParseMode.HTML, reply_markup=kb
        )
    except Exception:
        try:
            await callback.message.answer(
                text, parse_mode=ParseMode.HTML, reply_markup=kb
            )
        except Exception:
            pass


def _uid_callback(cb: CallbackQuery) -> Optional[int]:
    return cb.from_user.id if cb.from_user else None


# ---------------------------------------------------------------------------
# Игра «Память слов»
# ---------------------------------------------------------------------------

async def _begin_memory(callback: CallbackQuery, uid: int) -> None:
    words, _lures = make_memory_round()
    set_session(uid, {"game": "memory", "phase": "show", "words": words})
    text = (
        "🧠 <b>Память слов</b>\n\n"
        "Запомни 6 слов:\n\n"
        + " · ".join(f"<b>{w}</b>" for w in words)
        + "\n\nКогда запомнишь — жми «Дальше»."
    )
    kb = InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="Дальше →", callback_data="game:mem:next"
                )
            ],
            [InlineKeyboardButton(text="⬅️ К играм", callback_data="games")],
        ]
    )
    await _show(callback, text, kb)


async def _finish_memory(
    target: Any, uid: int, words: List[str], text: str
) -> None:
    clear_session(uid, "memory")
    hits, missed = grade_recall(words, text)
    lines = [
        f"🧠 <b>Память: {len(hits)} из {len(words)}</b>",
        "",
        "<b>Ты вспомнил(а):</b> " + (", ".join(hits) if hits else "—"),
    ]
    if missed:
        lines.append("<b>Пропустил(а):</b> " + ", ".join(missed))
    else:
        lines.append("Все слова на месте. ✅")
    lines += [
        "",
        "Повторение с новыми словами закрепляет лучше — попробуй ещё раз "
        "или возьми другую игру.",
    ]
    await target.answer(
        "\n".join(lines),
        parse_mode=ParseMode.HTML,
        reply_markup=_done_kb("memory"),
    )


# ---------------------------------------------------------------------------
# Игра «N-back 2»
# ---------------------------------------------------------------------------

def _nback_view(session: Dict[str, Any]) -> Tuple[str, InlineKeyboardMarkup]:
    seq: List[str] = session["seq"]
    i: int = int(session["i"])
    lines = [
        "🔁 <b>N-back 2</b>",
        "",
        f"Буква {i + 1} из {len(seq)}",
        "",
        f"<b>{seq[i]}</b>",
        "",
        (
            "Совпадает ли она с буквой два шага назад?"
            if i >= 2
            else "Просто запоминай. Первые две буквы не оцениваются."
        ),
    ]
    if session.get("feedback"):
        lines += ["", str(session["feedback"])]
    rows = []
    if i >= 2:
        rows.append(
            [
                InlineKeyboardButton(
                    text="✅ Совпало", callback_data="game:nb:y"
                ),
                InlineKeyboardButton(
                    text="❌ Не совпало", callback_data="game:nb:n"
                ),
            ]
        )
    else:
        rows.append(
            [
                InlineKeyboardButton(
                    text="Дальше →", callback_data="game:nb:next"
                )
            ]
        )
    rows.append([InlineKeyboardButton(text="⬅️ К играм", callback_data="games")])
    return "\n".join(lines), InlineKeyboardMarkup(inline_keyboard=rows)


async def _begin_nback(callback: CallbackQuery, uid: int) -> None:
    seq = make_nback_sequence()
    session = {
        "game": "nback",
        "seq": seq,
        "i": 0,
        "correct": 0,
        "answered": 0,
        "feedback": "",
    }
    set_session(uid, session)
    text, kb = _nback_view(session)
    await _show(callback, text, kb)


# ---------------------------------------------------------------------------
# Игра «Цвета Струпа»
# ---------------------------------------------------------------------------

def _stroop_view(session: Dict[str, Any]) -> Tuple[str, InlineKeyboardMarkup]:
    trials: List[Tuple[int, int]] = session["trials"]
    i: int = int(session["i"])
    word_idx, ink_idx = trials[i]
    lines = [
        "🎨 <b>Цвета Струпа</b>",
        "",
        f"Проба {i + 1} из {len(trials)}",
        "",
        f"{COLORS[ink_idx][0]}  <b>{COLORS[word_idx][1].upper()}</b>",
        "",
        "Нажми цвет <b>квадрата</b>, а не то, что написано.",
    ]
    if session.get("feedback"):
        lines += ["", str(session["feedback"])]
    rows = [
        [
            InlineKeyboardButton(
                text=f"{COLORS[0][0]} Красный", callback_data="game:st:0"
            ),
            InlineKeyboardButton(
                text=f"{COLORS[1][0]} Синий", callback_data="game:st:1"
            ),
        ],
        [
            InlineKeyboardButton(
                text=f"{COLORS[2][0]} Зелёный", callback_data="game:st:2"
            ),
            InlineKeyboardButton(
                text=f"{COLORS[3][0]} Жёлтый", callback_data="game:st:3"
            ),
        ],
        [InlineKeyboardButton(text="⬅️ К играм", callback_data="games")],
    ]
    return "\n".join(lines), InlineKeyboardMarkup(inline_keyboard=rows)


async def _begin_stroop(callback: CallbackQuery, uid: int) -> None:
    session = {
        "game": "stroop",
        "trials": make_stroop_trials(),
        "i": 0,
        "correct": 0,
        "t0": _now(),
        "feedback": "",
    }
    set_session(uid, session)
    text, kb = _stroop_view(session)
    await _show(callback, text, kb)


# ---------------------------------------------------------------------------
# Игра «Счёт»
# ---------------------------------------------------------------------------

def _math_view(session: Dict[str, Any]) -> Tuple[str, InlineKeyboardMarkup]:
    trials: List[Dict[str, Any]] = session["trials"]
    i: int = int(session["i"])
    trial = trials[i]
    lines = [
        "🔢 <b>Счёт</b>",
        "",
        f"Вопрос {i + 1} из {len(trials)}",
        "",
        f"<b>{trial['q']} = ?</b>",
    ]
    if session.get("feedback"):
        lines += ["", str(session["feedback"])]
    opts: List[int] = trial["options"]
    rows = [
        [
            InlineKeyboardButton(
                text=str(opts[0]), callback_data="game:m:0"
            ),
            InlineKeyboardButton(
                text=str(opts[1]), callback_data="game:m:1"
            ),
        ],
        [
            InlineKeyboardButton(
                text=str(opts[2]), callback_data="game:m:2"
            ),
            InlineKeyboardButton(
                text=str(opts[3]), callback_data="game:m:3"
            ),
        ],
        [InlineKeyboardButton(text="⬅️ К играм", callback_data="games")],
    ]
    return "\n".join(lines), InlineKeyboardMarkup(inline_keyboard=rows)


async def _begin_math(callback: CallbackQuery, uid: int) -> None:
    session = {
        "game": "math",
        "trials": make_math_trials(),
        "i": 0,
        "correct": 0,
        "t0": _now(),
        "feedback": "",
    }
    set_session(uid, session)
    text, kb = _math_view(session)
    await _show(callback, text, kb)


# ---------------------------------------------------------------------------
# Роутер
# ---------------------------------------------------------------------------

@router.message(Command("games"))
async def cmd_games(message: types.Message) -> None:
    await message.answer(
        menu_text(), parse_mode=ParseMode.HTML, reply_markup=menu_kb()
    )


@router.callback_query(F.data == "games")
async def cb_games(callback: CallbackQuery) -> None:
    uid = _uid_callback(callback)
    if uid is not None:
        clear_session(uid)
    await _show(callback, menu_text(), menu_kb())
    await callback.answer()


@router.callback_query(F.data == "game:science")
async def cb_science(callback: CallbackQuery) -> None:
    kb = InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="🎮 К играм", callback_data="games")]
        ]
    )
    await _show(callback, science_text(), kb)
    await callback.answer()


@router.callback_query(F.data.startswith("game:"))
async def cb_game(callback: CallbackQuery) -> None:
    data = callback.data or ""
    parts = data.split(":")
    uid = _uid_callback(callback)
    if uid is None:
        await callback.answer()
        return

    if len(parts) >= 3 and parts[1] == "start":
        key = parts[2]
        text = intro_text(key)
        if not text:
            await callback.answer("Игра не найдена", show_alert=True)
            return
        await _show(callback, text, intro_kb(key))
        await callback.answer()
        return

    if len(parts) >= 3 and parts[1] == "begin":
        key = parts[2]
        if key == "memory":
            await _begin_memory(callback, uid)
        elif key == "nback":
            await _begin_nback(callback, uid)
        elif key == "stroop":
            await _begin_stroop(callback, uid)
        elif key == "math":
            await _begin_math(callback, uid)
        else:
            await callback.answer("Игра не найдена", show_alert=True)
            return
        await callback.answer()
        return

    session = get_session(uid)

    # --- память -----------------------------------------------------------
    if parts[1] == "mem":
        if not session or session.get("game") != "memory":
            await _show(
                callback,
                "Сессия истекла или прервана. Начни игру заново.",
                _expired_kb("memory"),
            )
            await callback.answer()
            return
        if len(parts) >= 3 and parts[2] == "next":
            session["phase"] = "recall"
            session["feedback"] = ""
            set_session(uid, session)
            text = (
                "Теперь вспомни слова и напиши их в чат одним сообщением "
                "через запятую или пробел.\n\nПорядок не важен. Можно "
                "написать меньше шести — покажу, какие пропустил(а)."
            )
            kb = InlineKeyboardMarkup(
                inline_keyboard=[
                    [
                        InlineKeyboardButton(
                            text="Не помню", callback_data="game:mem:skip"
                        )
                    ],
                    [InlineKeyboardButton(text="⬅️ К играм", callback_data="games")],
                ]
            )
            await _show(callback, text, kb)
            await callback.answer()
            return
        if len(parts) >= 3 and parts[2] == "skip":
            words = list(session.get("words") or [])
            if callback.message:
                await _finish_memory(callback.message, uid, words, "")
            await callback.answer()
            return
        await callback.answer()
        return

    # --- N-back -----------------------------------------------------------
    if parts[1] == "nb":
        if not session or session.get("game") != "nback":
            await _show(
                callback,
                "Сессия истекла или прервана. Начни игру заново.",
                _expired_kb("nback"),
            )
            await callback.answer()
            return
        action = parts[2] if len(parts) >= 3 else ""
        if action == "next":
            if int(session["i"]) < 2:
                session["i"] = int(session["i"]) + 1
                session["feedback"] = ""
                set_session(uid, session)
        elif action in ("y", "n"):
            seq: List[str] = session["seq"]
            i = int(session["i"])
            if i < 2 or i >= len(seq):
                await callback.answer()
                return
            expected = nback_is_match(seq, i)
            said = action == "y"
            ok = expected == said
            session["answered"] = int(session["answered"]) + 1
            session["correct"] = int(session["correct"]) + (1 if ok else 0)
            result = "✅ Верно" if ok else "❌ Ошибка"
            relation = "совпадает" if expected else "не совпадает"
            session["feedback"] = (
                f"{result}: {seq[i]} {relation} с {seq[i - 2]} (два шага назад)."
            )
            room = (i + 1) < len(seq)
            session["i"] = i + 1
            if not room:
                answered = int(session["answered"]) or 1
                correct = int(session["correct"])
                pct = round(100 * correct / answered)
                clear_session(uid, "nback")
                text = (
                    "🏁 <b>N-back 2 — готово</b>\n\n"
                    f"Точность: <b>{correct} из {answered}</b> ({pct}%).\n\n"
                    "Это тренировка рабочей памяти в самой задаче; перенос "
                    "на общий интеллект не гарантирован."
                )
                await _show(callback, text, _done_kb("nback"))
                await callback.answer()
                return
            set_session(uid, session)
        text, kb = _nback_view(session)
        await _show(callback, text, kb)
        await callback.answer()
        return

    # --- Струп ------------------------------------------------------------
    if parts[1] == "st":
        if not session or session.get("game") != "stroop":
            await _show(
                callback,
                "Сессия истекла или прервана. Начни игру заново.",
                _expired_kb("stroop"),
            )
            await callback.answer()
            return
        try:
            chosen = int(parts[2])
        except (IndexError, ValueError):
            await callback.answer()
            return
        trials: List[Tuple[int, int]] = session["trials"]
        i = int(session["i"])
        if i >= len(trials) or chosen not in range(len(COLORS)):
            await callback.answer()
            return
        word_idx, ink_idx = trials[i]
        ok = chosen == ink_idx
        session["correct"] = int(session["correct"]) + (1 if ok else 0)
        if ok:
            session["feedback"] = "✅ Верно."
        else:
            session["feedback"] = (
                f"❌ Ошибка: квадрат был {COLORS[ink_idx][1]}, "
                f"а слово — «{COLORS[word_idx][1]}»."
            )
        session["i"] = i + 1
        if int(session["i"]) >= len(trials):
            correct = int(session["correct"])
            total = len(trials)
            elapsed = max(0.1, _now() - float(session.get("t0", _now())))
            avg = elapsed / total
            clear_session(uid, "stroop")
            text = (
                "🏁 <b>Цвета Струпа — готово</b>\n\n"
                f"Точность: <b>{correct} из {total}</b>.\n"
                f"Среднее время пробы: <b>{avg:.1f} с</b>.\n\n"
                "Практика улучшает выполнение конфликтных проб и близкие "
                "задачи контроля внимания. Это не оценка интеллекта."
            )
            await _show(callback, text, _done_kb("stroop"))
            await callback.answer()
            return
        set_session(uid, session)
        text, kb = _stroop_view(session)
        await _show(callback, text, kb)
        await callback.answer()
        return

    # --- Счёт -------------------------------------------------------------
    if parts[1] == "m":
        if not session or session.get("game") != "math":
            await _show(
                callback,
                "Сессия истекла или прервана. Начни игру заново.",
                _expired_kb("math"),
            )
            await callback.answer()
            return
        try:
            chosen = int(parts[2])
        except (IndexError, ValueError):
            await callback.answer()
            return
        trials = session["trials"]
        i = int(session["i"])
        if i >= len(trials):
            await callback.answer()
            return
        trial = trials[i]
        opts: List[int] = trial["options"]
        if chosen not in range(len(opts)):
            await callback.answer()
            return
        picked = opts[chosen]
        answer = int(trial["answer"])
        ok = picked == answer
        session["correct"] = int(session["correct"]) + (1 if ok else 0)
        if ok:
            session["feedback"] = f"✅ Верно: {trial['q']} = {answer}."
        else:
            session["feedback"] = (
                f"❌ Неверно: {trial['q']} = {answer}, "
                f"а ты выбрал(а) {picked}."
            )
        session["i"] = i + 1
        if int(session["i"]) >= len(trials):
            correct = int(session["correct"])
            total = len(trials)
            elapsed = max(0.1, _now() - float(session.get("t0", _now())))
            avg = elapsed / total
            clear_session(uid, "math")
            text = (
                "🏁 <b>Счёт — готово</b>\n\n"
                f"Правильно: <b>{correct} из {total}</b>.\n"
                f"Среднее время ответа: <b>{avg:.1f} с</b>.\n\n"
                "Регулярная практика улучшает скорость и точность счёта. "
                "Перенос на другие способности ограничен."
            )
            await _show(callback, text, _done_kb("math"))
            await callback.answer()
            return
        set_session(uid, session)
        text, kb = _math_view(session)
        await _show(callback, text, kb)
        await callback.answer()
        return

    await callback.answer()


async def handle_text(message: types.Message, text: str) -> bool:
    """Обрабатывает ответ в игре «Память слов». True — текст был её ответом.

    Вызывается из on_text в bot.py до ИИ-ассистента и быстрых команд.
    """
    user = getattr(message, "from_user", None)
    if not user:
        return False
    uid = user.id
    session = get_session(uid)
    if (
        not session
        or session.get("game") != "memory"
        or session.get("phase") != "recall"
    ):
        return False
    words = list(session.get("words") or [])
    await _finish_memory(message, uid, words, text)
    return True
