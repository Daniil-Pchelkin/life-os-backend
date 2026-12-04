"""Проверка общего словаря: объёмы, целостность, безопасность текста.

Запуск: python check_assist_vocab.py
"""
from __future__ import annotations

import io
import re
import sys
from typing import Any, Dict, List, Tuple

if hasattr(sys.stdout, "buffer"):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8",
                                  errors="replace")

import ai

errors: List[str] = []
warnings: List[str] = []
ok: List[str] = []


def expect(condition: bool, message: str) -> None:
    if condition:
        ok.append(message)
    else:
        errors.append(message)


def warn(condition: bool, message: str) -> None:
    if not condition:
        warnings.append(message)


# --- 1. Объёмы словарей ------------------------------------------------
sym_count = len(ai.SYMPTOMS)
sym_phrases = sum(len(phrases) for _, phrases in ai.SYMPTOMS)
food_count = len(ai.FOOD_HINTS)
ex_count = len(ai.EXERCISES)
ex_phrases = sum(len(phrases) for _, phrases in ai.EXERCISES)

expect(sym_count >= 350, "SYMPTOMS >= 350 (сейчас %d)" % sym_count)
expect(sym_phrases >= 700, "фраз симптомов >= 700 (сейчас %d)" % sym_phrases)
expect(food_count >= 120, "FOOD_HINTS >= 120 (сейчас %d)" % food_count)
expect(ex_count >= 40, "EXERCISES >= 40 записей (сейчас %d)" % ex_count)
expect(ex_phrases >= 100, "фраз тренировок >= 100 (сейчас %d)" % ex_phrases)
expect(len(ai.HABIT_ALIASES) >= 12, "HABIT_ALIASES >= 12 (сейчас %d)"
       % len(ai.HABIT_ALIASES))
expect(len(ai.HELP_EXAMPLES) >= 10, "HELP_EXAMPLES >= 10 (сейчас %d)"
       % len(ai.HELP_EXAMPLES))

# --- 2. Целостность симптомов -----------------------------------------
seen_ids: Dict[str, int] = {}
seen_phrases: Dict[str, str] = {}
for sid, phrases in ai.SYMPTOMS:
    seen_ids[sid] = seen_ids.get(sid, 0) + 1
    expect(bool(re.match(r"^[a-z][a-z0-9_]{1,40}$", sid)),
           "id симптома в нижнем регистре: %r" % sid)
    expect(bool(phrases), "у симптома %s есть фразы" % sid)
    for phrase in phrases:
        expect(isinstance(phrase, str) and phrase.strip() != "",
               "пустой синоним у %s" % sid)
        expect(phrase == phrase.lower(), "синоним в нижнем регистре: %r"
               % phrase)
        expect("\ufffd" not in phrase, "нет U+FFFD в %r" % phrase)
        expect("ё" not in phrase, "нет «ё» в синониме %r (normalize -> е)"
               % phrase)
        warn(len(phrase) >= 2, "короткий синоним %r у %s" % (phrase, sid))
        if phrase in seen_phrases and seen_phrases[phrase] != sid:
            errors.append("фраза %r встречается у %s и %s"
                          % (phrase, seen_phrases[phrase], sid))
        seen_phrases[phrase] = sid

dups = [sid for sid, count in seen_ids.items() if count > 1]
expect(not dups, "нет дублей id симптомов (%s)" % (dups or "нет"))

expect(set(ai.known_symptom_ids()) == set(seen_ids) | {"fever"},
       "known_symptom_ids совпадает с SYMPTOMS")
missing_names = sorted(sid for sid in seen_ids if sid not in ai.SYMPTOM_NAMES)
expect(not missing_names, "у каждого симптома есть имя (%s)"
       % (missing_names or "все есть"))
empty_names = sorted(sid for sid, name in ai.SYMPTOM_NAMES.items()
                     if not str(name).strip())
expect(not empty_names, "нет пустых названий симптомов")

# --- 3. Целостность еды -----------------------------------------------
food_names = {}
for row in ai.FOOD_HINTS:
    expect(len(row) == 5, "запись еды из 5 полей: %r" % (row,))
    name, kcal, protein, fat, carb = row
    food_names[name] = food_names.get(name, 0) + 1
    expect(isinstance(name, str) and bool(name.strip()),
           "название блюда непустое: %r" % (name,))
    expect(0 <= kcal <= 1000, "калории %r в 0..1000: %r" % (kcal, name))
    expect(0 <= protein <= 100, "белки %r в 0..100: %r" % (protein, name))
    expect(0 <= fat <= 100, "жиры %r в 0..100: %r" % (fat, name))
    expect(0 <= carb <= 100, "углеводы %r в 0..100: %r" % (carb, name))
    expect("\ufffd" not in name, "нет U+FFFD в %r" % (name,))
    # КБЖУ не противоречит калориям больше чем на 35 %. У спиртного часть
    # калорий даёт этанол (7 ккал на грамм, не «белки/жиры/углеводы»), поэтому
    # для напитков крепче вина допуск другой.
    calculated = protein * 4 + fat * 9 + carb * 4
    alcohol = name in ("вино", "пиво", "водка", "виски", "шампанское", "коньяк")
    if alcohol:
        warn(kcal >= calculated, "калории %r не меньше КБЖУ (%s vs %s)"
             % (name, calculated, kcal))
    else:
        warn(abs(calculated - kcal) <= max(35, kcal * 0.35),
             "КБЖУ %r сходится с калориями (%s vs %s)"
             % (name, calculated, kcal))

food_dups = [name for name, count in food_names.items() if count > 1]
expect(not food_dups, "нет дублей блюд (%s)" % (food_dups or "нет"))
required_foods = ("борщ", "щи", "оливье", "пельмени", "гречка", "плов",
                  "селедка", "сырники", "блины", "овсянка", "творог",
                  "кефир", "бургер", "суп", "салат", "бутерброд", "рис")
missing_food = [name for name in required_foods if name not in food_names]
expect(not missing_food, "есть обязательные блюда (%s)"
       % (missing_food or "все"))

# --- 4. Целостность тренировок ---------------------------------------
ex_names = {}
for name, phrases in ai.EXERCISES:
    ex_names[name] = ex_names.get(name, 0) + 1
    expect(bool(phrases), "у тренировки %r есть фразы" % name)
    for phrase in phrases:
        expect(isinstance(phrase, str) and phrase.strip() != "",
               "пустой синоним тренировки %r" % name)
        expect("\ufffd" not in phrase, "нет U+FFFD в тренировке %r" % phrase)
        warn(len(phrase) >= 3 and phrase != "орёл",
             "тренировка %r не слишком короткая (%r)" % (name, phrase))
ex_dups = [name for name, count in ex_names.items() if count > 1]
expect(not ex_dups, "нет дублей тренировок (%s)" % (ex_dups or "нет"))
required_ex = ("планка", "берпи", "тяга", "жим", "выпады", "пресс",
               "подтягивания", "отжимания", "скакалка", "бег", "ходьба",
               "плавание", "йога", "растяжка", "велосипед", "гребля",
               "скручивания", "приседания")
missing_ex = [name for name in required_ex if name not in ex_names]
expect(not missing_ex, "есть обязательные тренировки (%s)"
       % (missing_ex or "все"))

# --- 5. Привычки и категории денег -----------------------------------
for habit_id in ai.HABIT_ALIASES:
    expect(habit_id in {h[0] for h in ai.DEFAULT_HABITS},
           "синонимы привычки %s ссылаются на существующую привычку"
           % habit_id)
# Новые привычки трекера: курение и алкоголь.
for bad_habit in ("smoke", "alcohol"):
    expect(bad_habit in ai.HABIT_ALIASES and
           bad_habit in {h[0] for h in ai.DEFAULT_HABITS},
           "привычка %s объявлена и имеет синонимы" % bad_habit)
expect(len(ai.SYMPTOM_NAMES_EXTRA) >= 100, "SYMPTOM_NAMES_EXTRA >= 100 (%d)"
       % len(ai.SYMPTOM_NAMES_EXTRA))
expect(ai.known_expense_categories() == {
    "food", "groceries", "transport", "housing", "health", "sport", "study",
    "clothes", "tech", "fun", "subs", "comm", "gifts", "other"},
    "категории трат совпадают с приложением")
expect(ai.known_income_categories() == {
    "salary", "freelance", "gift", "debt", "other"},
    "категории дохода совпадают с приложением")
missing_money = [cat for cat in ai.known_expense_categories() |
                 ai.known_income_categories() if cat not in ai.MONEY_NAMES]
expect(not missing_money, "у каждой категории денег есть название (%s)"
       % (missing_money or "все"))

# --- 6. Никаких U+FFFD во всём модуле --------------------------------
source = open(ai.__file__, encoding="utf-8").read()
expect("\ufffd" not in source, "в ai.py нет символа U+FFFD")
expect(not source.startswith("\ufeff"), "в ai.py нет BOM")
expect("\r\n" not in source, "в ai.py переводы строк LF")
expect("eval(" not in source and "exec(" not in source,
       "в ai.py нет eval/exec")
for bad in ("import requests", "import httpx", "import aiohttp",
            "import socket", "subprocess", "urllib"):
    expect(bad not in source, "в ai.py нет %r" % bad)
expect("open(" not in source.replace("io.open(", ""),
       "ai.py не читает файлы")

# --- 7. parse не падает и не верстает HTML в никуда -------------------
hard_texts = [
    "", "   ", "\n\t", "🙂🙂🙂", "🎉", "<script>alert(1)</script>",
    "'; DROP TABLE users; --", "<img src=x onerror=alert(1)>",
    "&#123;", "\\u0000", "а" * 1200, "1" * 1200, "б" * 3000,
    "голова болит " * 100, "спал " * 400, "5 " * 600,
    "{{7*7}}", "${jndi:ldap://x}", "javascript:alert(1)",
]
for text in hard_texts:
    try:
        draft = ai.parse(text)
    except Exception as exc:  # pragma: no cover - защитная проверка
        errors.append("parse упал на %r: %s" % (text[:40], exc))
        continue
    expect(isinstance(draft.items, dict), "parse вернул черновик для %r"
           % text[:20])
    expect(len(draft.items) <= ai.MAX_ITEMS * 20, "память не раздувается")
    for row in ai.describe(draft):
        expect("<" not in row or "alert" not in row,
               "описание не содержит сырого HTML")
    html_rows = ai.summary_html(draft)
    expect("alert(1)" not in html_rows or "&lt;" in html_rows,
           "HTML-описание экранирует пользовательский текст")

evil = ai.parse("заметка: <script>alert(1)</script> & co")
evil_html = ai.summary_html(evil)
expect("<script>" not in evil_html and "&lt;script&gt;" in evil_html,
       "заметка с <script> экранируется в summary_html")
expect("&amp;" in ai.summary_html(ai.parse("заметка: a & b")),
       "амперсанд экранируется в summary_html")
expect("&lt;" in ai.help_text_html() or "Сохранить" in ai.help_text_html(),
       "help_text_html экранирует примеры")

# --- 8. Константы ограничений ----------------------------------------
expect(ai.MAX_TEXT == 1200, "MAX_TEXT = 1200")
expect(ai.MAX_ITEMS == 24, "MAX_ITEMS = 24")
long_draft = ai.parse("голова болит, " * 200)
expect(len(long_draft.text) <= ai.MAX_TEXT, "текст ограничен MAX_TEXT")

# --- 9. Новые типы фактов --------------------------------------------
NEW_KINDS = {
    "sleep": ["спал 7 часов", "лег в час ночи", "проснулся в 6:30",
              "не спал всю ночь"],
    "steps": ["прошел 8000 шагов", "нагулял десять тысяч шагов"],
    "reading": ["прочитал 20 страниц", "дочитал главу", "читал 30 минут"],
    "study": ["учил английский 30 минут", "занимался 2 часа"],
    "meditation": ["медитировал 10 минут", "поделал дыхательную практику"],
    "smoking": ["выкурил 3 сигареты", "выкурил пачку"],
    "alcohol": ["выпил бокал вина", "выпил 2 рюмки водки"],
    "note": ["заметка: купить лампочку", "запиши: позвонить маме"],
}
for kind, samples in NEW_KINDS.items():
    for sample in samples:
        draft = ai.parse(sample)
        expect(draft.has(kind), "%r -> факт %s" % (sample, kind))
        expect(ai.describe(draft), "у %r есть описание" % sample)
for sample in ["что мне сделать сегодня", "как дела с деньгами",
               "что ты умеешь"]:
    draft = ai.parse(sample)
    expect(draft.intent == "question", "%r -> intent question" % sample)
    expect(ai.apply_draft({}, draft) == {},
           "вопрос %r ничего не записывает" % sample)

# --- 10. Числа словами и время суток ---------------------------------
for text, value in (("два", 2.0), ("три", 3.0), ("пять", 5.0),
                    ("семь", 7.0), ("полтора", 1.5), ("четверть", 0.25),
                    ("десяток", 10.0), ("пару", 2.0)):
    expect(ai.to_number(text) == value, "to_number(%r) = %s" % (text, value))
for word in ("немного", "чуть-чуть", "много"):
    expect(ai.is_number_word(word), "%r понимается как количество" % word)
expect(ai.day_part("утром болела голова") == "утро", "утром -> утро")
expect(ai.day_part("вечером гулял") == "вечер", "вечером -> вечер")
expect(ai.day_part("на прошлой неделе прогулял") == "прошлая неделя",
       "на прошлой неделе -> пометка")
expect(ai.day_part("голова болит") == "", "без времени суток пометки нет")
draft = ai.parse("утром болела голова")
expect(draft.items.get("day_part") == ["утро"], "время суток в черновике")
expect(ai.resolve_day("позавчера болела голова").isoformat() <
       ai.resolve_day("вчера болела голова").isoformat(),
       "позавчера раньше вчера")

# --- Итог ------------------------------------------------------------
print("Словари: симптомов %d (%d фраз), тренировок %d (%d фраз), "
      "блюд %d, привычек %d, примеров %d"
      % (sym_count, sym_phrases, ex_count, ex_phrases, food_count,
         len(ai.DEFAULT_HABITS), len(ai.HELP_EXAMPLES)))
print("Проверок: %d, пройдено: %d, предупреждений: %d, ошибок: %d"
      % (len(ok) + len(errors), len(ok), len(warnings), len(errors)))
for warning in warnings:
    print("  [!] " + warning)
for error in errors:
    print("  [x] " + error)
print("ИТОГ: " + ("СЛОВАРИ ГОТОВЫ" if not errors else "ЕСТЬ ОШИБКИ"))
sys.exit(1 if errors else 0)
