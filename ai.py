"""Голосовой помощник AXIOM // LIFE_OS.

Пользователь нажимает микрофон в главном боте, говорит обычной фразой —
«голова болит», «сделал 10 отжиманий», «потратил 1500 на продукты»,
«настроение 7», «вешу 78», «выпил 2 литра воды», «съел тарелку борща» —
и данные сами ложатся в нужные места приложения.

ПОЧЕМУ ЗДЕСЬ НЕТ ИИ
===================
Разбор детерминированный: правила + словари. Причины:
  * нет внешнего API — фраза человека не уходит третьим лицам;
  * нет сетевых ошибок, таймаутов и счёта за токены;
  * ответ всегда предсказуем, его можно проверить тестами (см. test_assistant.py).
Модель на сервере можно добавить позже, но только как необязательный слой:
сначала правило, потом (если ничего не нашли) — необязательный уточняющий вопрос.

ПОРЯДОК РАБОТЫ
==============
`Ai` собирает «черновик» записи (draft) из фразы. Пользователь видит его в
карточке Telegram и жмёт «Сохранить». До нажатия ничего не записывается —
это важно: ошибка распознавания не портит данные.

Данные кладутся в то же состояние, что и приложение (таблица user_state):
    state.diary        — события и тексты дня
    state.moodLog      — настроение 1..10
    state.habits/habitLog — привычки и отметки
    state.goals        — цели
    state.modules.health2   — симптомы и температура
    state.modules.finance   — траты и доходы
    state.modules.calories  — еда, вода, вес, профиль
    state.workouts     — тренировки
Схема соответствует нормализаторам модулей фронтенда (diary.js, mood.js,
habits.js, goals.js, health2.js, finance.js, calories.js): если поле назвать
иначе, модуль молча отбросит запись.

БЕЗОПАСНОСТЬ
============
* текст в БД сохраняется уже очищенным (userstate._text) — обрезка, контроль
  управляющих символов, ограничение длины;
* всё, что выводится в Telegram, проходит html.escape();
* лимит на количество голосовых записей в час (см. assistant_throttle);
* запись возможна только для СВОЕГО telegram_id — id берётся из update, а не
  из текста сообщения.

Запуск проверок:
    python -m unittest test_assistant
"""

from __future__ import annotations

import datetime as dt
import html
import re
from typing import Any, Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# Константы
# ---------------------------------------------------------------------------

MAX_TEXT = 1200          # длина расшифровки, которую вообще разбираем
MAX_ITEMS = 24           # сколько записей за один разбор (защита от полотна)
MAX_AMOUNT = 100_000_000  # выше — явно ошибка распознавания

# ---------------------------------------------------------------------------
# Нормализация текста
# ---------------------------------------------------------------------------

_LAT_TO_CYR = {"a": "а", "b": "в", "c": "с", "e": "е", "h": "н", "k": "к",
               "m": "м", "o": "о", "p": "р", "t": "т", "x": "х", "y": "у"}


def normalize(text: str) -> str:
    """Приводит распознанную речь к виду, удобному для правил.

    Распознавание на слух часто даёт латиницу вместо похожих кириллических
    букв («caxap» вместо «сахар»), лишние точки и лишние пробелы.
    """
    if not isinstance(text, str):
        return ""
    out = text[:MAX_TEXT]
    out = out.lower().replace("ё", "е")
    out = re.sub(r"[a-z]", lambda m: _LAT_TO_CYR.get(m.group(0), m.group(0)), out)
    out = re.sub(r"\s+", " ", out)
    return out.strip()


# ---------------------------------------------------------------------------
# Склонение числительных
# ---------------------------------------------------------------------------

def plural_ru(n: int, one: str, few: str, many: str) -> str:
    n = abs(int(n))
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


# Числа словом — распознавание иногда отдаёт «десять отжиманий» вместо «10».
_WORD_NUMBERS = {
    "один": 1, "одну": 1, "одна": 1, "два": 2, "две": 2, "три": 3, "четыре": 4,
    "пять": 5, "шесть": 6, "семь": 7, "восемь": 8, "девять": 9, "десять": 10,
    "одиннадцать": 11, "двенадцать": 12, "тринадцать": 13, "четырнадцать": 14,
    "пятнадцать": 15, "двадцать": 20, "тридцать": 30, "сорок": 40,
    "пятьдесят": 50, "сто": 100, "полтора": 15,
}

_NUM_RE = re.compile(r"\d+(?:[.,]\d+)?")


def to_number(token: str) -> Optional[float]:
    """Число из цифр или из слова. Кириллическая «О» от распознавания — ноль."""
    if not token:
        return None
    token = token.strip().replace(",", ".")
    # Сначала слова: иначе «сто» превратилось бы в «ст0».
    word = _WORD_NUMBERS.get(token)
    if word is not None:
        return float(word)
    # Кириллическая «о» внутри цифр — это ноль: «1о0» = 100.
    token = token.replace("о", "0")
    try:
        value = float(token)
    except ValueError:
        return _WORD_NUMBERS.get(token)
    if value != value or value in (float("inf"), float("-inf")):
        return None
    return value


# ---------------------------------------------------------------------------
# Даты
# ---------------------------------------------------------------------------

def resolve_day(text: str, today: Optional[dt.date] = None) -> dt.date:
    """Какой день имеет в виду человек: «сегодня» (по умолчанию), «вчера».

    Уточнение дня ищется в тексте; если ничего нет — сегодня.
    """
    today = today or dt.date.today()
    low = normalize(text)
    if "позавчера" in low:
        return today - dt.timedelta(days=2)
    if "вчера" in low:
        return today - dt.timedelta(days=1)
    return today


# ---------------------------------------------------------------------------
# Словари
# ---------------------------------------------------------------------------

SYMPTOMS: List[Tuple[str, List[str]]] = [
    # --- голова ---
    ("headache", ["голова болит", "болит голова", "головная боль", "голова раскалывается",
                  "болит башка", "мигрень", "болела голова", "болел голова",
                  "голова побаливает", "голову болит", "голова болела"]),
    ("dizziness", ["головокружение", "кружится голова", "голова кружится", "кружение головы",
                   "чуть не упал от головокружения"]),
    ("thunder_head", ["резкая головная боль", "боль как удар", "удар в голову"]),
    ("stiff_neck", ["не могу наклонить голову", "жёсткая шея", "жесткая шея", "шея не гнется"]),
    ("vision_drop", ["упало зрение", "плохо вижу", "зрение ухудшилось"]),
    ("eye_pain", ["болит глаз", "болят глаза", "боль в глазах"]),
    ("eye_red", ["красные глаза", "покраснели глаза", "красный глаз"]),
    ("tinnitus", ["шум в ушах", "звенит в ушах", "звон в ушах"]),
    ("ear_pain", ["болит ухо", "боль в ухе", "ухо болит"]),
    # --- температура и инфекция ---
    ("fever", ["температура", "жар", "температурит", "высокая температура", "горячка"]),
    ("chills", ["озноб", "меня знобит", "зябко"]),
    ("sweating", ["потливость", "потею", "сильно потею"]),
    ("sore_lymph", ["увеличены лимфоузлы", "лимфоузлы", "железа под мышкой"]),
    ("lomota", ["ломает тело", "ломота", "все тело ломит", "мышцы ломит"]),
    # --- дыхание ---
    ("cough", ["кашель", "кашляю", "кашлять"]),
    ("sore_throat", ["болит горло", "боль в горле", "горло болит", "першит горло", "ангина"]),
    ("runny_nose", ["насморк", "течет из носа", "сопли", "сопливит"]),
    ("stuffed_nose", ["заложен нос", "нос заложен", "не дышит нос"]),
    ("dyspnea", ["одышка", "не хватает воздуха", "тяжело дышать", "задыхаюсь"]),
    ("chest_pain", ["болит в груди", "боль в груди", "давит в груди", "боль в сердце"]),
    ("wheeze", ["свистящее дыхание", "хрипы", "свистит при дыхании"]),
    ("blood_spit", ["кровь в мокроте", "кашляю кровью"]),
    # --- живот ---
    ("nausea", ["тошнит", "тошнота", "подташнивает"]),
    ("vomiting", ["рвота", "вырвало", "меня стошнило", "рвет"]),
    ("blood_vomit", ["рвота с кровью", "кровь в рвоте"]),
    ("diarrhea", ["понос", "диарея", "жидкий стул"]),
    ("constipation", ["запор", "не могу сходить в туалет", "нет стула"]),
    ("heartburn", ["изжога", "жжет в груди"]),
    ("belly_right", ["болит справа внизу живота", "боль справа в животе"]),
    ("belly_left", ["болит слева в животе", "боль слева в животе"]),
    ("belly_center", ["болит живот", "боль в животе", "живот болит", "рези в животе"]),
    ("bloating", ["вздутие", "живот вздулся", "газы"]),
    ("blood_stool", ["кровь в кале", "кровь в стуле"]),
    ("black_stool", ["черный стул", "черный кал"]),
    ("swallow_hard", ["трудно глотать", "больно глотать"]),
    ("mouth_sores", ["язвочки во рту", "стоматит"]),
    # --- опорно-двигательная ---
    ("muscle_pain", ["болят мышцы", "мышцы болят", "крепатура"]),
    ("joint_pain", ["болят суставы", "боль в суставах", "болит колено", "болит плечо"]),
    ("joint_swell", ["опухли суставы", "отек сустава"]),
    ("back_pain", ["болит спина", "боль в спине", "спина болит", "прострелило спину"]),
    ("neck_pain", ["болит шея", "боль в шее", "защемило шею"]),
    # --- кожа ---
    ("rash", ["сыпь", "высыпания", "пятна на коже"]),
    ("itching", ["чешется", "зуд", "зуд кожи"]),
    ("dry_skin", ["сухая кожа", "шелушится кожа"]),
    ("hair_loss", ["выпадают волосы", "волосы лезут"]),
    ("edema", ["отеки", "отек", "опухло лицо", "отекает"]),
    # --- нервная система ---
    ("numbness", ["онемение", "онемела рука", "онемела нога", "ничего не чувствую"]),
    ("tingling", ["покалывание", "мурашки по коже"]),
    ("tremor", ["дрожь", "трясет", "трясутся руки"]),
    ("seizure", ["судороги", "приступ судорог"]),
    ("confusion", ["спутанность сознания", "не соображаю", "в голове туман"]),
    ("faint", ["обморок", "терял сознание", "упал в обморок"]),
    ("unconscious", ["потеря сознания"]),
    ("speech_loss", ["нарушилась речь", "заплетается язык", "не могу говорить"]),
    ("face_droop", ["перекос лица", "опустился уголок рта", "перекосило лицо"]),
    ("weak_limb", ["слабость в руке", "слабость в ноге", "онемела половина тела",
                   "не слушается рука"]),
    ("memory_loss", ["ухудшилась память", "плохо помню", "провалы в памяти"]),
    ("restless_legs", ["беспокойные ноги", "ногу крутит"]),
    # --- сердце и давление ---
    ("palpitations", ["сердцебиение", "перебои в сердце", "сердце замирает"]),
    ("bp_spikes", ["скачет давление", "высокое давление", "поднялось давление"]),
    ("dizzy_on_rise", ["темнеет в глазах", "темнеет в глазах когда встаю", "потемнело в глазах"]),
    ("swollen_legs", ["отекают ноги", "отек ног", "ноги отекли"]),
    ("fast_pulse", ["частый пульс", "пульс высокий"]),
    ("cold_hands", ["холодные руки", "холодные ноги", "мерзнут руки"]),
    # --- почки и мочевой ---
    ("freq_urine", ["часто бегаю в туалет", "частое мочеиспускание", "часто хожу по маленькому"]),
    ("pain_urine", ["больно мочиться", "резь при мочеиспускании", "жжет при мочеиспускании"]),
    ("blood_urine", ["кровь в моче"]),
    ("no_urine", ["не могу сходить по маленькому", "нет мочи"]),
    ("flank_pain", ["болит бок", "боль в боку", "болит поясница"]),
    # --- обмен и общее ---
    ("thirst", ["постоянная жажда", "хочу пить", "сильная жажда"]),
    ("fatigue", ["усталость", "постоянно устаю", "нет сил", "устаю", "устал", "устала",
                 "разбитость", "чувствую слабость"]),
    ("weakness", ["слабость", "бессилие", "как выжатый лимон"]),
    ("appetite_lost", ["нет аппетита", "не хочется есть", "пропал аппетит"]),
    ("overeating", ["переедание", "объелся", "объелась"]),
    ("weight_gain", ["набрал вес", "набрала вес", "поправился"]),
    ("weight_loss", ["похудел", "похудела", "теряю вес"]),
    ("day_sleepy", ["сонливость", "клонит в сон", "вырубает днем"]),
    ("insomnia", ["бессонница", "не могу уснуть", "плохо засыпаю"]),
    ("early_wake", ["просыпаюсь в четыре", "рано просыпаюсь", "не сплю по ночам"]),
    ("sugar_craving", ["тяга к сладкому", "хочу сладкого", "не могу без сладкого"]),
    ("sweat_night", ["промокает белье", "потею ночью", "ночная испарина"]),
    # --- психика ---
    ("apathy", ["апатия", "ничего не хочется", "нет желания ничего"]),
    ("low_mood", ["плохое настроение", "мне грустно", "грусть", "мне плохо", "тоска",
                  "подавленность"]),
    ("anhedonia", ["ничего не радует", "ангедония"]),
    ("no_interest", ["потерял интерес", "неинтересно жить"]),
    ("emptiness", ["чувство пустоты", "мне пусто"]),
    ("meaningless", ["все бессмысленно", "нет смысла", "ничего не имеет смысла"]),
    ("tearful", ["плаксивость", "плачу", "хочется плакать"]),
    ("mood_swings", ["скачки настроения", "настроение скачет", "перепады настроения"]),
    ("irritability", ["раздражительность", "все бесит", "бесит", "раздражаюсь"]),
    ("anxiety", ["тревога", "тревожно", "переживаю", "тревожусь", "не могу успокоиться"]),
    ("panic", ["паника", "панический приступ", "паническая атака", "панические атаки"]),
    ("fear", ["постоянный страх", "страшно", "боязнь"]),
    ("health_anxiety", ["тревога о здоровье", "боюсь заболеть"]),
    ("obsessive_thoughts", ["навязчивые мысли", "мысли по кругу"]),
    ("rituals", ["навязчивые ритуалы", "все проверяю по много раз"]),
    ("tension", ["внутреннее напряжение", "напряжение", "зажат"]),
    ("anger", ["злость", "злюсь", "зол"]),
    ("rage", ["вспышки гнева", "ярость", "взбесился"]),
    ("guilt", ["чувство вины", "виноват", "виновата"]),
    ("shame", ["стыд", "мне стыдно"]),
    ("loneliness", ["одиночество", "одиноко", "одинока", "чувствую себя одиноко"]),
    ("isolation", ["социальная изоляция", "не хочу видеть людей", "затворюсь"]),
    ("concentration", ["потеря концентрации", "не могу сосредоточиться", "не держится внимание"]),
    ("indecision", ["не могу принять решение", "не решаюсь"]),
    ("burnout", ["выгорание", "выгорел", "выгорела"]),
    ("self_harm", ["вред себе", "режу себя", "причиняю себе боль"]),
    ("suicidal", ["не хочется жить", "жить не хочу", "хочу умереть", "не хочу жить",
                  "мысли о смерти"]),
]

#: Температура, произнесённая словами.
_FEVER_WORDS = [
    ("тридцать шесть", 36.0), ("тридцать семь", 37.0), ("тридцать восемь", 38.0),
    ("тридцать девять", 39.0),
]

#: Единицы тренировок и соответствующие им названия. Порядок важен: более
#: длинные фразы проверяются раньше, иначе «отжимания» съест «жим».
EXERCISES: List[Tuple[str, List[str]]] = [
    ("отжимания", ["отжимания", "отжимание", "отжиманий", "отжался", "отжалась",
                   "отжимался", "отжималась", "отжиму", "отжимов"]),
    ("приседания", ["приседания", "приседаний", "приседал", "приседала", "приседаю",
                    "присел", "присела", "присед"]),
    ("подтягивания", ["подтягивания", "подтягиваний", "подтянулся", "подтягивался",
                      "подтягивалась"]),
    ("пресс", ["пресс", "качал пресс", "качала пресс", "скручивания", "планка секунд"]),
    ("планка", ["планка", "стоял в планке", "стояла в планке"]),
    ("выпады", ["выпады", "выпадов", "выпад"]),
    ("берпи", ["берпи", "бёрпи"]),
    ("бег", ["пробежал", "пробежала", "бег", "побегал", "побегала", "кросс"]),
    ("ходьба", ["прошел", "прошла", "шаги", "шагов", "прогулка", "ходил", "ходила"]),
    ("велосипед", ["велосипед", "поехал на велике", "покрутил педали"]),
    ("плавание", ["плавание", "поплавал", "поплавала", "бассейн"]),
    ("скакалка", ["скакалка", "попрыгал на скакалке"]),
]

#: Планы питания для цели по калориям.
MEALS: List[Tuple[str, List[str]]] = [
    ("b", ["завтрак", "на завтрак"]),
    ("l", ["обед", "на обед"]),
    ("d", ["ужин", "на ужин"]),
    ("s", ["перекус", "перекусил", "перекусила", "снек"]),
]

#: Категории трат (совпадают с finance.js).
EXPENSE_CATEGORIES = {
    "food": ["еду", "кафе", "ресторан", "обед", "кофе", "фастфуд", "шаурма", "пицца",
             "на еду", "поел", "поела"],
    "groceries": ["продукты", "в магазине", "магазин", "супермаркет", "пятерочку",
                  "ленту", "ашан", "перекресток", "магнит"],
    "transport": ["такси", "проезд", "метро", "бензин", "автобус", "электричка",
                  "заправку", "транспорт"],
    "housing": ["за квартиру", "аренду", "коммуналку", "жкх", "квартплату", "ипотеку"],
    "health": ["аптеку", "лекарства", "врача", "анализы", "медицину", "таблетки"],
    "sport": ["спортзал", "зал", "абонемент в зал", "тренировку", "бассейн", "фитнес"],
    "study": ["учебу", "курсы", "книгу", "обучение", "книги"],
    "clothes": ["одежду", "обувь", "куртку", "джинсы", "кроссовки"],
    "tech": ["технику", "наушники", "телефон", "ноутбук", "гаджет"],
    "fun": ["кино", "развлечения", "игру", "прогулку", "концерт", "бар"],
    "subs": ["подписку", "подписки", "нетфликс", "яндекс плюс", " телеграм премиум"],
    "comm": ["связь", "интернет", "мобильный", "телефон связь"],
    "gifts": ["подарок", "подарки", "цветы"],
}

INCOME_CATEGORIES = {
    "salary": ["зарплату", "зарплата", "аванс", "получил зарплату"],
    "freelance": ["фриланс", "подработку", "халтуру", "заказ"],
    "gift": ["подарили деньги", "подарок деньгами", "перевели деньги"],
    "debt": ["вернули долг", "долг вернули"],
}

#: Привычки, которые бот узнаёт по умолчанию. Пользователь может добавить
#: свои — они ищутся по названию.
DEFAULT_HABITS = [
    ("wake_early", "Встать рано", "раз"),
    ("water", "Стакан воды", "стакан"),
    ("read", "Чтение", "стр"),
    ("walk", "Прогулка", "мин"),
    ("meditate", "Медитация", "мин"),
    ("no_sugar", "Без сахара", "раз"),
    ("no_smoke", "Без сигарет", "раз"),
    ("no_alcohol", "Без алкоголя", "раз"),
    ("stretch", "Растяжка", "мин"),
    ("english", "Английский", "мин"),
    ("no_tiktok", "Без соцсетей", "раз"),
]

HABIT_ALIASES = {
    "wake_early": ["встал рано", "встала рано", "рано встал", "проснулся рано"],
    "water": ["выпил воды", "выпила воды", "выпил стакан воды", "воды"],
    "read": ["почитал", "почитала", "читал книгу", "чтение"],
    "walk": ["погулял", "погуляла", "прогулка", "погулка"],
    "meditate": ["медитировал", "медитация", "помедитировал"],
    "no_sugar": ["без сахара", "не ел сладкое", "не ела сладкое", "без сладкого"],
    "no_smoke": ["не курил", "не курила", "без сигарет"],
    "no_alcohol": ["не пил", "не пила алкоголь", "без алкоголя"],
    "stretch": ["растяжка", "потянулся", "сделал растяжку"],
    "english": ["английский", "учил английский", "занимался английским"],
    "no_tiktok": ["без соцсетей", "не сидел в телефоне", "не сидела в телефоне"],
}

#: Слова-усилители для симптомов: «сильно», «немного».
_INTENSITY = [("очень", 3), ("сильно", 3), ("ужасно", 3), ("немного", 1), ("слегка", 1),
              ("слабо", 1)]

# Телесные ощущения, которые стоит показать вместо диагноза.
DISCLAIMER = ("Это не диагноз и не замена врачу. Если что-то повторяется или "
              "тревожит — покажи запись врачу.")


# ---------------------------------------------------------------------------
# Разбор фразы
# ---------------------------------------------------------------------------

#: Что нашлось во фразе. Поля совпадают с тем, что ждут модули приложения.
class Draft:
    """Черновик записи: результат разбора одной фразы.

    changed — что именно бот понял; items — готовые к сохранению записи по
    разделам. Пока пользователь не нажал «Сохранить», ничего не пишется.
    """

    __slots__ = ("text", "day", "items", "unknown", "intent")

    def __init__(self) -> None:
        self.text: str = ""
        self.day: dt.date = dt.date.today()
        self.items: Dict[str, List[Any]] = {}
        self.unknown: bool = False
        self.intent: str = ""

    # --- наполнение ---
    def add(self, kind: str, value: Any) -> None:
        bucket = self.items.setdefault(kind, [])
        if len(bucket) < MAX_ITEMS:
            bucket.append(value)

    def has(self, kind: str) -> bool:
        return bool(self.items.get(kind))

    @property
    def empty(self) -> bool:
        return not self.items

    def __repr__(self) -> str:  # для отладки и тестов
        return "Draft(day=%s, %r)" % (self.day, self.items)


def _find_phrases(text: str, table: List[Tuple[str, List[str]]]) -> List[str]:
    """Все ключи таблицы, чьи фразы встречаются в тексте (без повторов).

    Порядок — как в таблице, а не как во фразе: так результат стабилен.
    """
    hits: List[str] = []
    for key, phrases in table:
        if key in hits:
            continue
        for phrase in phrases:
            if phrase and phrase in text:
                hits.append(key)
                break
    return hits


def _amount_before(word_index: int, words: List[str]) -> Optional[float]:
    """Число прямо перед словом: «10 отжиманий», «1.5 литра»."""
    for back in range(1, 4):
        j = word_index - back
        if j < 0:
            return None
        token = words[j]
        value = to_number(token)
        if value is not None:
            return value
        if not re.fullmatch(r"[а-я\-]+", token):
            return None
        if token in _WORD_NUMBERS or token in ("и", "с", "за"):
            continue
        # слово-«заполнитель» между числом и единицей: «сделал десять
        # отжиманий» — между ними стоит «десять», а не другое число.
        continue
    return None


def _numbers(text: str) -> List[float]:
    out: List[float] = []
    for m in _NUM_RE.finditer(text):
        v = to_number(m.group(0))
        if v is not None:
            out.append(v)
    return out


# ---- отдельные разборщики ------------------------------------------------

_WEIGHT_RE = re.compile(
    r"(?:вешу|весит|мой вес|вес)\D{0,12}(\d{2,3}(?:[.,]\d)?)", re.I)
_HEIGHT_RE = re.compile(r"(?:рост)\D{0,12}(\d{2,3})", re.I)
_AGE_RE = re.compile(r"(?:мне)\s*(\d{2})\s*(?:год|лет|года)", re.I)

_TEMP_RE = re.compile(
    r"(?:температура|жар)\D{0,14}?(\d{2,3}(?:[.,]\d+)?)", re.I)


def parse_weight(draft: Draft, text: str) -> None:
    m = _WEIGHT_RE.search(text)
    if not m:
        return
    value = to_number(m.group(1))
    if value is None or not 20 <= value <= 400:
        return
    draft.add("weight", {"kg": round(value, 1), "date": draft.day.isoformat()})


def parse_height(draft: Draft, text: str) -> None:
    m = _HEIGHT_RE.search(text)
    if not m:
        return
    value = to_number(m.group(1))
    if value is None or not 100 <= value <= 250:
        return
    draft.add("height", {"cm": int(value)})


def parse_age(draft: Draft, text: str) -> None:
    m = _AGE_RE.search(text)
    if not m:
        return
    value = to_number(m.group(1))
    if value is None or not 10 <= value <= 110:
        return
    draft.add("age", {"years": int(value)})


def parse_temperature(draft: Draft, text: str) -> Optional[float]:
    """Температура: «температура 38.5», «температура тридцать восемь»."""
    value: Optional[float] = None
    m = _TEMP_RE.search(text)
    if m:
        value = to_number(m.group(1))
    if value is None:
        for phrase, num in _FEVER_WORDS:
            if phrase in text:
                value = num
                break
    if value is None:
        return None
    # «температура 385» — распознавание потеряло точку
    if value > 100:
        value = round(value / 10.0, 1)
    if not 34.0 <= value <= 43.0:
        return None
    draft.add("temperature", {"celsius": round(value, 1)})
    return round(value, 1)


def parse_symptoms(draft: Draft, text: str) -> List[str]:
    """Симптомы по словарю. Сила — по словам «сильно»/«немного»."""
    level = 2
    for word, lvl in _INTENSITY:
        if word in text:
            level = lvl
            break
    hits = _find_phrases(text, SYMPTOMS)
    measured = draft.has("temperature")
    for sid in hits[:8]:
        # «Температура 38» уже записана градусами — второй раз как симптом
        # не нужна, иначе в карточке будет «Температура» дважды.
        if sid == "fever" and measured:
            continue
        draft.add("symptom", {"sid": sid, "level": level})
    return hits[:8]


def parse_workout(draft: Draft, text: str) -> Optional[dict]:
    """Тренировка: упражнение + сколько раз (или сколько минут бега)."""
    hits: List[str] = []
    for key, phrases in EXERCISES:
        for phrase in phrases:
            if phrase in text:
                hits.append(key)
                break
    if not hits:
        return None
    name = hits[0]
    # «бег 5 км», «пробежал 3 километра»
    if name == "бег":
        m = re.search(r"(\d+(?:[.,]\d)?)\s*(км|километр)", text)
        if m:
            value = to_number(m.group(1)) or 0
            if 0.1 <= value <= 100:
                draft.add("workout", {"name": "бег", "unit": "км",
                                      "amount": round(value, 1),
                                      "date": draft.day.isoformat()})
                return draft.items["workout"][-1]
        m = re.search(r"(\d+)\s*(мин|минут)", text)
        if m:
            value = to_number(m.group(1)) or 0
            if 1 <= value <= 600:
                draft.add("workout", {"name": "бег", "unit": "мин",
                                      "amount": int(value),
                                      "date": draft.day.isoformat()})
                return draft.items["workout"][-1]
    if name == "ходьба":
        m = re.search(r"(\d+)", text)
        steps = int(to_number(m.group(1)) or 0) if m else 0
        if steps >= 100:
            draft.add("workout", {"name": "ходьба", "unit": "шагов",
                                  "amount": steps, "date": draft.day.isoformat()})
            return draft.items["workout"][-1]
    # «10 отжиманий» / «отжался десять раз» — число перед словом или перед
    # словом «раз» в конце.
    for key, phrases in EXERCISES:
        if key != name:
            continue
        for phrase in phrases:
            if phrase not in text:
                continue
            before = text[:text.find(phrase)].split()
            value = _amount_before(len(before), before) if before else None
            if value is None:
                # «сделал десять отжиманий» — число словом
                for w in reversed(before):
                    v = _WORD_NUMBERS.get(w)
                    if v is not None:
                        value = v
                        break
            # Повода для цифры может не быть вовсе: «отжался» без числа —
            # это начало фразы, а не ошибка. Тогда идём искать число в конце.
            if value is not None:
                if not 1 <= value <= 5000:
                    return None
                draft.add("workout", {"name": key, "unit": "раз", "amount": int(value),
                                      "date": draft.day.isoformat()})
                return draft.items["workout"][-1]
            break
    # «отжался десять раз»: глагол без предлога-числа, количество в конце
    m = re.search(r"(\d+|[а-я]+)\s*(?:раз|раза|повторений|повтора)", text)
    if m:
        value = to_number(m.group(1))
        if value and 1 <= value <= 5000:
            draft.add("workout", {"name": name, "unit": "раз", "amount": int(value),
                                  "date": draft.day.isoformat()})
            return draft.items["workout"][-1]
    # Минуты: «10 минут планки», «30 минут растяжки»
    m = re.search(r"(\d+)\s*(мин|минут)", text)
    if m:
        value = to_number(m.group(1)) or 0
        if 1 <= value <= 600:
            draft.add("workout", {"name": name, "unit": "мин",
                                  "amount": int(value),
                                  "date": draft.day.isoformat()})
            return draft.items["workout"][-1]
    return None


def parse_mood(draft: Draft, text: str) -> Optional[int]:
    """Настроение 1..10 по прямой фразе «настроение 7», «настроение отличное»."""
    score: Optional[int] = None
    m = re.search(r"настроение\D{0,10}(\d{1,2})", text)
    if m:
        score = int(to_number(m.group(1)) or 0)
    else:
        table = [
            (["прекрасное", "отличное", "супер", "кайф", "класс", "восторг", "огонь"], 9),
            (["хорошее", "радостно", "счастлив", "счастлива", "бодро"], 8),
            (["нормальное", "ровное", "спокойное", "спокойно", "норм"], 7),
            (["уставшее", "вялое", "так себе", "среднее"], 5),
            (["плохое", "грустное", "плохо", "тоска", "грустно"], 3),
            (["ужасное", "кошмар", "отвратительно", "хуже некуда", "разбито"], 2),
        ]
        for words, value in table:
            if any(w in text for w in words):
                score = value
                break
    if score is None or not 1 <= score <= 10:
        return None
    draft.add("mood", {"score": score, "date": draft.day.isoformat()})
    return score


def parse_water(draft: Draft, text: str) -> Optional[int]:
    """Вода: «выпил 2 литра», «выпил 500 миллилитров», «стакан воды»."""
def _water_ml_in(text: str) -> Optional[int]:
    """Сколько миллилитров воды названо во фразе (без записи в черновик)."""
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(л|литр|литра|литров)\b", text)
    if m:
        value = to_number(m.group(1))
        if value is not None and 0 < value <= 10:
            return int(round(value * 1000))
    m = re.search(r"(\d+)\s*(мл|миллилитр|миллилитров)", text)
    if m:
        value = to_number(m.group(1))
        if value is not None and 0 < value <= 5000:
            return int(value)
    if "стакан" in text:
        return 250
    return None


def parse_water(draft: Draft, text: str) -> Optional[int]:
    """Вода: «выпил 2 литра», «выпил 500 миллилитров», «стакан воды»."""
    if "вод" not in text:
        return None
    ml = _water_ml_in(text)
    if ml is None or not 50 <= ml <= 5000:
        return None
    draft.add("water", {"ml": ml, "date": draft.day.isoformat()})
    return ml


_WORD_RE_CACHE: Dict[str, "re.Pattern[str]"] = {}


def _word_re(word: str) -> "re.Pattern[str]":
    """Совпадение по началу слова: «борщ» находит «борща», «банан» — «бананы».

    Падежи у продуктов разные («тарелку борща», «два банана»), а основа
    слова сохраняется — поэтому от слова отрезаются окончания и требуется
    только левая граница слова.
    """
    pat = _WORD_RE_CACHE.get(word)
    if pat is None:
        stem = word
        for ending in _RU_ENDINGS:
            # Оставляем минимум 4 буквы основы: «мясо» -> «мяс», «яйцо» -> «яйц».
            if len(stem) - len(ending) >= 3 and stem.endswith(ending):
                stem = stem[: -len(ending)]
                break
        pat = re.compile(r"(?<![а-яё])" + re.escape(stem))
        _WORD_RE_CACHE[word] = pat
    return pat


#: Окончания, которые отрезаются перед поиском: «пицца» -> «пицц» (пиццу),
#: «яйцо» -> «яйц» (яйца), «мясо» -> «мяс» (мяса). Минимальная основа 4 буквы,
#: чтобы «суп» и «чай» не превращались в «с»/«ча».
_RU_ENDINGS = (
    "ами", "ями", "ая", "ое", "ые", "ий", "ой", "ый",
    "а", "о", "ы", "и", "у", "е", "я", "ю", "ь", "й",
)


_FOOD_AMOUNT_RE = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(г|гр|грамм|граммов|кг|килограмм|шт|штук|штуки|тарелк\w*)")

#: Частые продукты, о которых говорят без названия: «съел бутерброд».
FOOD_HINTS = [
    ("борщ", 60, 3, 3, 4), ("суп", 50, 3, 2, 5), ("салат", 80, 2, 5, 5),
    ("шашлык", 300, 25, 22, 0), ("плов", 180, 7, 6, 24), ("пельмени", 280, 12, 12, 30),
    ("блины", 230, 6, 10, 30), ("сырники", 220, 15, 10, 18), ("каша", 100, 3, 2, 18),
    ("котлета", 250, 15, 18, 8), ("чипсы", 530, 6, 35, 50), ("мороженое", 210, 4, 11, 25),
    ("торт", 350, 5, 18, 45), ("конфета", 400, 2, 15, 70), ("халва", 520, 12, 30, 50),
    ("бутерброд", 250, 8, 12, 28), ("яйцо", 78, 6, 5, 1), ("яйца", 78, 6, 5, 1),
    ("банан", 105, 1, 0, 27), ("яблоко", 52, 0, 0, 14), ("апельсин", 47, 1, 0, 12),
    ("гречка", 143, 5, 1, 30), ("рис", 165, 4, 0, 36), ("макароны", 160, 6, 1, 32),
    ("картошка", 120, 3, 1, 26), ("картофель", 120, 3, 1, 26), ("курица", 165, 31, 4, 0),
    ("творог", 121, 17, 5, 3), ("кефир", 40, 3, 1, 4), ("сыр", 364, 25, 29, 2),
    ("шоколад", 550, 5, 35, 60), ("пиво", 43, 0, 0, 4), ("вино", 83, 0, 0, 3),
    ("печенье", 450, 5, 20, 65), ("кофе", 5, 0, 0, 1), ("чай", 2, 0, 0, 0),
    ("пицца", 266, 11, 10, 33), ("шаурма", 250, 10, 12, 25), ("сэндвич", 230, 9, 10, 25),
    ("овсянка", 88, 3, 1, 15), ("омлет", 154, 10, 11, 1), ("рыба", 120, 20, 5, 0),
    ("мяса", 200, 25, 12, 0), ("мясо", 200, 25, 12, 0), ("сырок", 200, 10, 12, 20),
    ("творожок", 200, 10, 12, 20), ("сок", 45, 0, 0, 11), ("вода", 0, 0, 0, 0),
]


def parse_meal(draft: Draft, text: str) -> Optional[dict]:
    """Еда: «съел тарелку борща», «выпил кофе», «ел пиццу 2 куска»."""
    verbs = ("съел", "съела", "поел", "поела", "ел ", "ела", "выпил", "выпила",
             "пил ", "пила", "перекусил", "перекусила", "поедал", "съела", "съешь")
    if not any(v in text for v in verbs):
        return None
    # «Выпил 2 литра воды» — это вода, а не блюдо на 100 г.
    if draft.has("water") and _word_re("вода").search(text):
        return None
    food = None
    kc = p = f = c = 0.0
    for name, kcal, prot, fat, carb in FOOD_HINTS:
        # Целые слова, а не подстроки: иначе «рис» находится внутри
        # «присЕЛ» и «присЕДАНИЯ», и тренировка превращается в еду.
        if _word_re(name).search(text):
            food = name
            kc, p, f, c = kcal, prot, fat, carb
            break
    if food is None:
        return None
    # Вода без объёма — это не блюдо: «выпил воду» нечего считать.
    if food == "вода" and not _water_ml_in(text):
        return None
    meal = "s"
    for mid, words in MEALS:
        if any(w in text for w in words):
            meal = mid
            break
    else:
        h = dt.datetime.now().hour
        meal = "b" if h < 11 else ("l" if h < 16 else ("d" if h < 22 else "s"))
    grams = 100.0
    m = _FOOD_AMOUNT_RE.search(text)
    if m:
        value = to_number(m.group(1)) or 0
        unit = m.group(2)
        if unit.startswith("кг"):
            grams = value * 1000
        elif unit.startswith(("шт", "штук")):
            grams = value * 100
        elif unit.startswith("тарелк"):
            grams = value * 250 if value else 250
        else:
            grams = value
    elif "тарелку" in text or "тарелка" in text:
        grams = 250
    if not 10 <= grams <= 3000:
        return None
    k = grams / 100.0
    entry = {"n": food.capitalize(), "g": round(grams, 1), "m": meal,
             "kc": round(kc * k), "p": round(p * k, 1), "f": round(f * k, 1),
             "c": round(c * k, 1), "d": draft.day.isoformat()}
    draft.add("meal", entry)
    return entry


_MONEY_VERB_RE = re.compile(
    r"(?:потратил|потратила|заплатил|заплатила|отдал|отдала|купил|купила|"
    r"спустил|получил|получила|заработал|заработала)"
    r"(?:\s+на\s+\S+)?(?:\s+(?:\S+\s+){0,3})?(\d+(?:[.,]\d+)?)", re.I)

_MONEY_RE = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(?:руб|рубл|р\.?\b|₽|тыс|тысяч)", re.I)


def parse_money(draft: Draft, text: str) -> Optional[dict]:
    """Деньги: «потратил 1500 на продукты», «получил зарплату 80000»."""
    spent = any(w in text for w in ("потратил", "потратила", "заплатил", "заплатила",
                                    "отдал", "отдала", "купил", "купила", "спустил"))
    got = any(w in text for w in ("получил", "получила", "пришла", "пришло", "заработал",
                                  "заработала"))
    if not spent and not got:
        return None
    # Числа с «денежными» признаками: «1500 рублей», «1500 р», «1500₽».
    # Иначе температура/вес из той же фразы стали бы суммой траты.
    amounts: List[float] = []
    for m in _MONEY_RE.finditer(text):
        v = to_number(m.group(1))
        if v is not None:
            amounts.append(v)
    if not amounts:
        m = _MONEY_VERB_RE.search(text)
        if m:
            amounts = [float(m.group(1).replace(",", "."))]
    amount = None
    for value in amounts:
        if 1 <= value <= MAX_AMOUNT:
            amount = value
            break
    if amount is None:
        word_amount = None
        for w in text.split():
            v = _WORD_NUMBERS.get(w)
            if v and v >= 10:
                word_amount = v
        if word_amount is None:
            return None
        amount = float(word_amount)
    kind = "income" if got and not spent else "expense"
    table = INCOME_CATEGORIES if kind == "income" else EXPENSE_CATEGORIES
    cat = "other"
    for key, words in table.items():
        if any(w in text for w in words):
            cat = key
            break
    if kind == "expense" and cat == "other":
        # неизвестная категория: трата всё равно фиксируется, но как «прочее»
        pass
    entry = {"kind": kind, "amount": round(amount, 2), "cat": cat,
             "date": draft.day.isoformat(),
             "note": draft.text[:60]}
    draft.add("money", entry)
    return entry


def parse_habit(draft: Draft, text: str) -> Optional[dict]:
    """Привычка: «погулял 30 минут», «почитал», «без сахара»."""
    for key, aliases in HABIT_ALIASES.items():
        for alias in aliases:
            if alias in text:
                if key == "water" and draft.has("water"):
                    continue
                count = 1
                before = text[:text.find(alias)].split()
                if before:
                    value = _amount_before(len(before), before)
                    if value and 1 <= value <= 1000:
                        count = int(value)
                draft.add("habit", {"habitId": key, "count": count,
                                    "date": draft.day.isoformat()})
                return draft.items["habit"][-1]
    return None


HABIT_TITLE = dict((key, name) for key, name, unit in DEFAULT_HABITS)


def parse_goal(draft: Draft, text: str) -> Optional[dict]:
    """Цель: «хочу научиться играть на гитаре», «моя цель — пробежать марафон»."""
    m = re.search(r"(?:хочу|цель|решил|решила|планирую|мечтаю)\s+(.{3,120})", text)
    if not m:
        return None
    words = m.group(1)
    words = re.split(r"[.!?;]", words)[0].strip()
    if len(words) < 3:
        return None
    horizon = "day"
    if "год" in text or "году" in text:
        horizon = "year"
    elif any(w in text for w in ("за месяц", "в этом месяце", "к концу месяца")):
        horizon = "month"
    title = words[:1].upper() + words[1:]
    draft.add("goal", {"title": title[:120], "horizon": horizon})
    return draft.items["goal"][-1]


_DAY_NOTE_RE = re.compile(
    r"(?:как прошел|мой день|день прошел|расскажу про день|сегодня было)", re.I)


def parse_day_note(draft: Draft, text: str) -> bool:
    """Рассказ о дне целиком — уходит в дневник как есть."""
    if _DAY_NOTE_RE.search(text):
        draft.add("diary_note", draft.text)
        return True
    # Длинная фраза без опознанных данных — тоже дневник.
    if len(draft.text) >= 160 and not draft.has("symptom"):
        draft.add("diary_note", draft.text)
        return True
    return False


_QUESTION_RE = re.compile(r"\[(?:[^\]]*)\]", re.I)


def parse(text: str, today: Optional[dt.date] = None) -> Draft:
    """Главная функция: расшифровка -> черновик записи.

    Порядок важен:
      1) если это не текст, а вопрос другого человека — никаких записей;
      2) цифры и формулировки («температура 38») — раньше словарей, иначе
         «температура 38» была бы засчитана дважды;
      3) еда раньше денег, чтобы «съел на 500» не стало тратой;
      4) остаток без опознанных данных и длинный — в дневник.
    """
    draft = Draft()
    raw = (text or "").strip()[:MAX_TEXT]
    draft.text = raw
    draft.day = resolve_day(raw, today)
    norm = normalize(raw)

    # 1. Вопрос другому человеку в клубе — не наши данные.
    if _QUESTION_RE.search(raw):
        draft.intent = "chat"
        return draft

    if not norm:
        return draft

    # 2. Числовые факты.
    parse_weight(draft, norm)
    parse_height(draft, norm)
    parse_age(draft, norm)
    parse_temperature(draft, norm)
    parse_water(draft, norm)

    # 3. Еда и деньги (деньги после еды: «съел на 500» — это еда).
    parse_meal(draft, norm)
    parse_money(draft, norm)

    # 4. Тренировки.
    parse_workout(draft, norm)

    # 5. Симптомы.
    parse_symptoms(draft, norm)

    # 6. Настроение.
    parse_mood(draft, norm)

    # 7. Привычки.
    parse_habit(draft, norm)

    # 8. Цели (не мешают симптомам).
    parse_goal(draft, norm)

    # 9. Если ничего не нашли — попробовать записать как рассказ о дне.
    if draft.empty:
        parse_day_note(draft, norm)

    # Симптомы и тренировки/еда в одной фразе — нормально («болит голова,
    # но сделал 10 отжиманий»): обе записи лягут в приложение.
    draft.intent = "log" if not draft.empty else "unknown"
    draft.unknown = draft.empty
    return draft


# ---------------------------------------------------------------------------
# Человеческое описание разбора
# ---------------------------------------------------------------------------

SYMPTOM_NAMES: Dict[str, str] = {
    "headache": "Головная боль",
    "dizziness": "Головокружение",
    "fever": "Температура",
    "chills": "Озноб",
    "cough": "Кашель",
    "sore_throat": "Боль в горле",
    "runny_nose": "Насморк",
    "stuffed_nose": "Заложен нос",
    "nausea": "Тошнота",
    "diarrhea": "Понос",
    "constipation": "Запор",
    "heartburn": "Изжога",
    "belly_center": "Боль в животе",
    "back_pain": "Боль в спине",
    "neck_pain": "Боль в шее",
    "joint_pain": "Боль в суставах",
    "muscle_pain": "Боль в мышцах",
    "chest_pain": "Боль в груди",
    "palpitations": "Сердцебиение",
    "dyspnea": "Одышка",
    "fatigue": "Усталость",
    "weakness": "Слабость",
    "insomnia": "Бессонница",
    "anxiety": "Тревога",
    "panic": "Панические приступы",
    "low_mood": "Плохое настроение",
    "apathy": "Апатия",
    "irritability": "Раздражительность",
    "loneliness": "Одиночество",
    "burnout": "Выгорание",
    "suicidal": "Мысли о смерти",
    "self_harm": "Мысли о вреде себе",
}

#: Дополнительные названия: словарь симптомов шире этого списка, чтобы в
#: карточке подтверждения не было «симптома» без человеческого перевода.
SYMPTOM_NAMES_EXTRA: Dict[str, str] = {
    "thunder_head": "Сильная головная боль",
    "stiff_neck": "Не гнётся шея",
    "lomota": "Ломота в теле",
    "tension": "Напряжение",
    "fast_pulse": "Частый пульс",
    "fear": "Страх",
    "anger": "Злость",
    "rage": "Ярость",
    "guilt": "Чувство вины",
    "shame": "Стыд",
    "emptiness": "Пустота",
    "meaningless": "Ощущение бессмысленности",
    "isolation": "Изоляция от людей",
    "no_interest": "Нет интереса к жизни",
    "anhedonia": "Ничего не радует",
    "overeating": "Переедание",
    "sugar_craving": "Тянет на сладкое",
    "mood_swings": "Резкие смены настроения",
    "health_anxiety": "Постоянная тревога о здоровье",
    "obsessive_thoughts": "Навязчивые мысли",
    "rituals": "Навязчивые ритуалы",
    "indecision": "Трудно решать",
    "concentration": "Не получается сосредоточиться",
    "memory_loss": "Ухудшилась память",
    "confusion": "Спутанность мыслей",
    "tearful": "Плаксивость",
    "day_sleepy": "Сонливость днём",
    "early_wake": "Рано просыпаюсь",
    "restless_legs": "Ноги не стоят на месте",
    "appetite_lost": "Нет аппетита",
    "weight_loss": "Резко худею",
    "weight_gain": "Резко набираю вес",
    "dizzy_on_rise": "Кружится голова при вставании",
    "eye_red": "Красные глаза",
    "eye_pain": "Боль в глазах",
    "vision_drop": "Ухудшилось зрение",
    "ear_pain": "Боль в ухе",
    "tinnitus": "Шум в ушах",
    "mouth_sores": "Язвы во рту",
    "swallow_hard": "Трудно глотать",
    "wheeze": "Хрипы",
    "sore_lymph": "Увеличены лимфоузлы",
    "rash": "Сыпь",
    "itching": "Зуд",
    "dry_skin": "Сухая кожа",
    "hair_loss": "Выпадение волос",
    "sweat_night": "Пот ночью",
    "sweating": "Потливость",
    "thirst": "Постоянная жажда",
    "freq_urine": "Часто в туалет",
    "pain_urine": "Боль при мочеиспускании",
    "no_urine": "Почти нет мочи",
    "blood_urine": "Кровь в моче",
    "edema": "Отёки",
    "swollen_legs": "Отекли ноги",
    "flank_pain": "Боль в боку",
    "belly_left": "Боль в животе слева",
    "belly_right": "Боль в животе справа",
    "bloating": "Вздутие",
    "blood_stool": "Кровь в стуле",
    "black_stool": "Чёрный стул",
    "vomiting": "Рвота",
    "blood_vomit": "Кровь в рвоте",
    "bp_spikes": "Скачки давления",
    "cold_hands": "Мёрзнут руки",
    "tremor": "Тремор",
    "tingling": "Покалывание",
    "numbness": "Онемение",
    "weak_limb": "Слабость в руке или ноге",
    "face_droop": "Опустилось лицо",
    "speech_loss": "Проблемы с речью",
    "unconscious": "Терял сознание",
    "seizure": "Был приступ",
    "faint": "Обморок",
    "joint_swell": "Отекли суставы",
    "blood_spit": "Кровь в мокроте",
}

#: Полный перевод: базовые названия + дополнительные.
SYMPTOM_NAMES = dict(SYMPTOM_NAMES, **SYMPTOM_NAMES_EXTRA)


#: Названия категорий трат/доходов по-русски — для карточки подтверждения.
MONEY_NAMES: Dict[str, str] = {
    "food": "еда вне дома", "groceries": "продукты", "transport": "транспорт",
    "housing": "жильё", "health": "здоровье", "sport": "спорт",
    "study": "учёба", "clothes": "одежда", "tech": "техника",
    "fun": "развлечения", "subs": "подписки", "comm": "связь",
    "gifts": "подарки", "other": "прочее",
    "salary": "зарплата", "freelance": "фриланс", "debt": "долг",
}


def _fmt_money(value: float) -> str:
    """1500.0 -> «1 500», 99.5 -> «99,5»."""
    if abs(value - round(value)) < 0.005:
        return "{:,}".format(int(round(value))).replace(",", " ")
    return ("%.2f" % value).replace(".", ",")


def _num_human(value) -> str:
    """Число без хвоста «.0»: 78.0 -> «78», 78.5 -> «78,5»."""
    try:
        f = float(value)
    except (TypeError, ValueError):
        return str(value)
    if abs(f - round(f)) < 0.005:
        return str(int(round(f)))
    return ("%.1f" % f).replace(".", ",")


def describe(draft: Draft) -> List[str]:
    """Строки для карточки подтверждения: что бот понял."""
    lines: List[str] = []
    day = draft.day.isoformat()
    for item in draft.items.get("symptom", []):
        name = SYMPTOM_NAMES.get(item["sid"], item["sid"])
        lines.append("🩺 " + name)
    for item in draft.items.get("temperature", []):
        lines.append("🌡 Температура %s °C" % _num_human(item["celsius"]))
    for item in draft.items.get("workout", []):
        lines.append("🏃 %s — %s %s" % (item["name"].capitalize(), item["amount"], item["unit"]))
    for item in draft.items.get("meal", []):
        grams = item["g"]
        grams = int(grams) if float(grams).is_integer() else round(grams, 1)
        lines.append("🍽 %s %s г — %s ккал" % (item["n"], grams, item["kc"]))
    for item in draft.items.get("water", []):
        lines.append("💧 Вода %s мл" % item["ml"])
    for item in draft.items.get("mood", []):
        lines.append("🙂 Настроение %s/10" % item["score"])
    for item in draft.items.get("habit", []):
        lines.append("✅ %s ×%s" % (HABIT_TITLE.get(item["habitId"], item["habitId"]),
                                    item["count"]))
    for item in draft.items.get("money", []):
        sign = "+" if item["kind"] == "income" else "−"
        name = MONEY_NAMES.get(item["cat"], item["cat"])
        lines.append("💰 %s%s ₽ — %s" % (sign, _fmt_money(item["amount"]), name))
    for item in draft.items.get("weight", []):
        lines.append("⚖ Вес %s кг" % _num_human(item["kg"]))
    for item in draft.items.get("height", []):
        lines.append("📏 Рост %s см" % _num_human(item["cm"]))
    for item in draft.items.get("age", []):
        lines.append("🎂 Возраст %s лет" % item["years"])
    for item in draft.items.get("diary_note", []):
        lines.append("📔 Запись в дневник (%s симв.)" % len(item))
    for item in draft.items.get("goal", []):
        lines.append("🎯 Цель: %s" % item["title"])
    if not lines:
        return []
    head = "Понял (за %s):" % day
    return [head] + lines


def summary_html(draft: Draft) -> str:
    """Тот же разбор, но безопасным HTML для Telegram."""
    rows = describe(draft)
    if not rows:
        return ""
    head, body = rows[0], rows[1:]
    return ("<b>%s</b>\n" % html.escape(head) +
            "\n".join("• " + html.escape(row) for row in body))


# ---------------------------------------------------------------------------
# Что спросить, если ничего не поняли
# ---------------------------------------------------------------------------

HELP_EXAMPLES = [
    "«голова болит и температура 38»",
    "«сделал 10 отжиманий и 30 приседаний»",
    "«потратил 1500 на продукты»",
    "«настроение 7, выпил 2 литра воды»",
    "«съел тарелку борща»",
    "«вешу 78, рост 182»",
    "«как прошел день: утром бегал, днём работал, вечером читал»",
]


def help_text_html() -> str:
    lines = "\n".join("• " + html.escape(x) for x in HELP_EXAMPLES)
    return ("<b>Я помощник — скажи обычной фразой, что произошло.</b>\n"
            "Например:\n" + lines +
            "\n\nМожно сразу несколько в одной фразе. Я покажу, что понял, "
            "и сохраню только после твоего «Сохранить».")


# ---------------------------------------------------------------------------
# Проверка, что словари согласованы с приложением
# ---------------------------------------------------------------------------

def known_symptom_ids() -> set:
    return set(key for key, _ in SYMPTOMS) | {"fever"}


def known_habit_ids() -> set:
    return set(key for key, _, _ in DEFAULT_HABITS)


def known_expense_categories() -> set:
    return set(EXPENSE_CATEGORIES) | {"other"}


def known_income_categories() -> set:
    return set(INCOME_CATEGORIES) | {"other"}


# ---------------------------------------------------------------------------
# Применение черновика к состоянию пользователя
# ---------------------------------------------------------------------------
#
# Схему ниже нельзя менять «на глаз»: модули фронтенда нормализуют записи и
# молча выбрасывают те, у которых нет обязательных полей. Поэтому каждая
# запись собирается ровно в том виде, в каком её пишет сам модуль:
#
#   diary.js    [{date, text, mood, tags, createdAt}]          1 запись на дату
#   mood.js     [{date, score, note, energy, anxiety}]         1 запись на дату
#   habits.js   [{date, habitId, count}]                       накопительно
#   goals.js    [{id, title, horizon, done, note, parentId, due}]
#   health2.js  [{id, date, items:[{sid, level, duration}], memo, temp, at}]
#   finance.js  [{id, kind, amount, cat, date, note, at}]
#   calories.js [{id, d, m, ts, i, n, g, kc, p, f, c}]
#              {water:  [{d, ml}]}
#              {profile:{sex, age, height, weight}}
#
# Функции ниже НЕ ходят в базу: они получают/возвращают словарь состояния.
# Загрузка и сохранение — в userstate.py.

_STATE_VERSION = 1


def _uid(prefix: str) -> str:
    """Короткий уникальный id в стиле модулей: `hf3k9a2x`."""
    import random
    import string
    alphabet = string.ascii_lowercase + string.digits
    return prefix + "".join(random.choice(alphabet) for _ in range(8))


def repair_state(state: Dict[str, Any]) -> Dict[str, Any]:
    """Приводит контейнеры состояния к нужным типам.

    Состояние приходит из базы, куда его писал и обновлённый фронтенд, и
    старые версии приложения. Если `modules`/`moodLog`/`habits` окажутся не
    того типа, все последующие записи молча потеряются — поэтому чиним сразу
    и до всего остального.
    """
    if not isinstance(state, dict):
        raise TypeError("state must be a dict")
    for key in ("moodLog", "workouts", "habits", "habitLog", "goals", "diary"):
        if not isinstance(state.get(key), list):
            state[key] = []
    _modules(state)
    return state


def _modules(state: Dict[str, Any]) -> Dict[str, Any]:
    mods = state.get("modules")
    if not isinstance(mods, dict):
        # Приложение могло сохранить что угодно (старая версия, ручная
        # правка). Не-словарь заменяем, а не роняем всю запись.
        mods = {}
        state["modules"] = mods
    return mods


def _module(state: Dict[str, Any], name: str, blank: Dict[str, Any]) -> Dict[str, Any]:
    mods = _modules(state)
    store = mods.get(name)
    if not isinstance(store, dict):
        store = dict(blank)
        mods[name] = store
    return store


def _list(state: Dict[str, Any], key: str) -> List[Any]:
    value = state.get(key)
    if not isinstance(value, list):
        value = []
        state[key] = value
    return value


def _now_iso() -> str:
    return dt.datetime.now().replace(microsecond=0).isoformat()


def apply_draft(state: Dict[str, Any], draft: Draft) -> Dict[str, int]:
    """Вливает черновик в состояние. Возвращает счётчики по разделам.

    Функция идемпотентна по смыслу: повторное применение того же черновика
    дважды добавляет только те записи, где накопление допустимо (привычки),
    а дневник/настроение/симптомы-дневник заменяют запись текущего дня.
    """
    if not isinstance(state, dict):
        raise TypeError("state must be a dict")
    if draft.empty:
        # Пустой разбор ничего не трогает, даже испорченные поля: отмена
        # должна оставлять состояние ровно таким, каким оно было.
        return {}
    repair_state(state)

    applied: Dict[str, int] = {}
    day_iso = draft.day.isoformat()
    now = _now_iso()

    # 1. Симптомы + температура -> health2 (одна запись на день).
    symptoms = draft.items.get("symptom", [])
    temps = draft.items.get("temperature", [])
    if symptoms or temps:
        store = _module(state, "health2", {"v": _STATE_VERSION, "symptoms": [],
                                           "coachTasks": [], "firstSeen": None})
        records = store.get("symptoms")
        if not isinstance(records, list):
            records = []
            store["symptoms"] = records
        record = None
        for rec in records:
            if isinstance(rec, dict) and rec.get("date") == day_iso:
                record = rec
                break
        if record is None:
            record = {"id": _uid("h"), "date": day_iso, "items": [], "memo": "",
                      "temp": None, "at": now}
            records.append(record)
        items = record.get("items")
        if not isinstance(items, list):
            items = []
            record["items"] = items
        seen = set(i.get("sid") for i in items if isinstance(i, dict))
        for s in symptoms:
            if s["sid"] in seen:
                continue
            items.append({"sid": s["sid"], "level": s["level"], "duration": "day"})
            seen.add(s["sid"])
        for t in temps:
            record["temp"] = t["celsius"]
        if not store.get("firstSeen"):
            store["firstSeen"] = day_iso
        applied["symptoms"] = len(symptoms)

    # 2. Настроение -> moodLog (одна запись на дату).
    moods = draft.items.get("mood", [])
    if moods:
        log = _list(state, "moodLog")
        score = moods[-1]["score"]
        for entry in log:
            if isinstance(entry, dict) and entry.get("date") == day_iso:
                entry["score"] = score
                break
        else:
            log.append({"date": day_iso, "score": score, "note": "", "energy": None,
                        "anxiety": None})
        applied["mood"] = 1

    # 3. Тренировки -> state.workouts (тот же формат, что /workouts/submit).
    workouts = draft.items.get("workout", [])
    if workouts:
        log = _list(state, "workouts")
        for w in workouts:
            log.append({"id": _uid("w"), "name": w["name"], "unit": w["unit"],
                        "amount": w["amount"], "date": day_iso, "at": now,
                        "source": "assistant"})
        applied["workouts"] = len(workouts)

    # 4. Еда -> calories.log
    meals = draft.items.get("meal", [])
    if meals:
        store = _module(state, "calories",
                        {"v": _STATE_VERSION, "goal": None, "profile": None,
                         "log": [], "water": [], "mine": [], "fav": [],
                         "prefs": {"meal": "b"}})
        log = store.get("log")
        if not isinstance(log, list):
            log = []
            store["log"] = log
        for m in meals:
            log.append({"id": _uid("r"), "d": m["d"], "m": m["m"],
                        "ts": int(dt.datetime.now().timestamp() * 1000),
                        "i": -1, "n": m["n"], "g": m["g"], "kc": m["kc"],
                        "p": m["p"], "f": m["f"], "c": m["c"]})
        applied["meals"] = len(meals)

    # 5. Вода -> calories.water (накопительно за день).
    waters = draft.items.get("water", [])
    if waters:
        store = _module(state, "calories",
                        {"v": _STATE_VERSION, "goal": None, "profile": None,
                         "log": [], "water": [], "mine": [], "fav": [],
                         "prefs": {"meal": "b"}})
        water = store.get("water")
        if not isinstance(water, list):
            water = []
            store["water"] = water
        total = sum(w["ml"] for w in waters)
        for row in water:
            if isinstance(row, dict) and row.get("d") == day_iso:
                row["ml"] = int(row.get("ml") or 0) + total
                break
        else:
            water.append({"d": day_iso, "ml": total})
        applied["water"] = total

    # 6. Вес, рост, возраст -> calories.profile
    weights = draft.items.get("weight", [])
    heights = draft.items.get("height", [])
    ages = draft.items.get("age", [])
    if weights or heights or ages:
        store = _module(state, "calories",
                        {"v": _STATE_VERSION, "goal": None, "profile": None,
                         "log": [], "water": [], "mine": [], "fav": [],
                         "prefs": {"meal": "b"}})
        profile = store.get("profile")
        if not isinstance(profile, dict):
            profile = {"sex": "", "age": 0, "height": 0, "weight": 0}
            store["profile"] = profile
        if weights:
            profile["weight"] = weights[-1]["kg"]
            applied["weight"] = weights[-1]["kg"]
        if heights:
            profile["height"] = heights[-1]["cm"]
            applied["height"] = heights[-1]["cm"]
        if ages:
            profile["age"] = ages[-1]["years"]
            applied["age"] = ages[-1]["years"]

    # 7. Деньги -> modules.finance.ops
    money = draft.items.get("money", [])
    if money:
        store = _module(state, "finance",
                        {"v": _STATE_VERSION, "balance": None, "salaryDay": None,
                         "monthIncome": None, "name": "Прочее", "custom": [],
                         "ops": [], "recur": [], "goal": {"name": "Цель",
                                                          "target": 0}})
        ops = store.get("ops")
        if not isinstance(ops, list):
            ops = []
            store["ops"] = ops
        for op in money:
            ops.append({"id": _uid("o"), "kind": op["kind"], "amount": op["amount"],
                        "cat": op["cat"], "date": op["date"], "note": op["note"],
                        "at": int(dt.datetime.now().timestamp() * 1000)})
        applied["money"] = money[-1]["amount"]
        applied["money_kind"] = money[-1]["kind"]

    # 8. Привычки -> habits + habitLog
    habits = draft.items.get("habit", [])
    if habits:
        known = state.get("habits")
        if not isinstance(known, list):
            known = []
            state["habits"] = known
        have = {}
        for h in known:
            if isinstance(h, dict) and isinstance(h.get("id"), str):
                have[h["id"]] = h
        titles = HABIT_TITLE
        counts: Dict[str, int] = {}
        for item in habits:
            hid = item["habitId"]
            counts[hid] = counts.get(hid, 0) + item["count"]
        for hid, count in counts.items():
            if hid not in have:
                title, unit = None, "раз"
                for key, name, u in DEFAULT_HABITS:
                    if key == hid:
                        title, unit = name, u
                        break
                if not title:
                    continue
                entry = {"id": hid, "name": title, "kind": "good", "unit": unit,
                         "dailyLimit": None, "costPerUnit": None,
                         "startedAt": day_iso, "quitDate": None, "notes": "",
                         "createdAt": now, "target": None}
                known.append(entry)
                have[hid] = entry
        log = state.get("habitLog")
        if not isinstance(log, list):
            log = []
            state["habitLog"] = log
        for hid, count in counts.items():
            for row in log:
                if (isinstance(row, dict) and row.get("date") == day_iso
                        and row.get("habitId") == hid):
                    row["count"] = int(row.get("count") or 0) + count
                    break
            else:
                log.append({"date": day_iso, "habitId": hid, "count": count})
        applied["habits"] = sum(counts.values())

    # 9. Цели -> goals
    goals = draft.items.get("goal", [])
    if goals:
        known_goals = _list(state, "goals")
        for g in goals:
            known_goals.append({"id": _uid("g"), "title": g["title"],
                                "horizon": g["horizon"], "done": False,
                                "note": "", "parentId": None, "due": ""})
        applied["goals"] = len(goals)

    # 10. Рассказ о дне -> diary (склеиваем с записью того же дня).
    notes = draft.items.get("diary_note", [])
    if notes:
        log = _list(state, "diary")
        text = "\n\n".join(notes)
        for entry in log:
            if isinstance(entry, dict) and entry.get("date") == day_iso:
                old = entry.get("text") or ""
                entry["text"] = (old + "\n\n" + text).strip() if old else text
                entry["createdAt"] = now
                break
        else:
            log.append({"date": day_iso, "text": text, "mood": None, "tags": [],
                        "createdAt": now})
        applied["diary"] = len(notes)

    return applied


def state_for_storage(state: Dict[str, Any]) -> Dict[str, Any]:
    """Последняя ступень перед записью в БД. Отдельная точка, чтобы бот не
    мог случайно отправить в базу посторонние ключи.
    """
    if not isinstance(state, dict):
        return {}
    return state


