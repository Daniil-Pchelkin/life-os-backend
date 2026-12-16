"""Проверка помощника целиком (без сети и без Telegram).

Что проверяется:
  1) разбор живых фраз — «голова болит», «сделал 10 отжиманий», рассказ о дне;
  2) состояние после сохранения принимает валидатор userstate.sanitize_state —
     иначе запись молча пропадёт при сохранении;
  3) настройки помощника (assistant_store) не ломаются;
  4) хендлер бота зарегистрирован, команда /assist в меню есть;
  5) в исходниках бота нет «сырой» вставки пользовательского текста в HTML.

ИИ-ассистент (Synapse) появился в 1.3.0: к детерминированному помощнику
добавлены ai_chat.py (контракт/валидация действий/фолбэк), llm.py (единственное
место с сетевым клиентом к LLM) и ai_bot.py (обращение «Synapse» в Telegram).
Проверка «нет внешних ИИ» осознанно сужена: детерминированный разбор (ai.py) и
assistant_store.py по-прежнему не ходят в сеть и не знают про LLM; сеть живёт
только в llm.py, а без ключа/при недоступности LLM отвечает детерминированный
фолбэк (это проверяют test_ai_chat.py и test_ai_bot.py).

Запуск: python check_assistant.py
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import re
import sys

import ai

FAILS: list[str] = []
CHECKS = 0


def ok(cond, message: str) -> bool:
    global CHECKS
    CHECKS += 1
    if not cond:
        FAILS.append(message)
    return bool(cond)


# ---------------------------------------------------------------------------
# 1. Разбор фраз
# ---------------------------------------------------------------------------

CASES = [
    ("голова болит", "symptom", "headache"),
    ("болела голова целый день", "symptom", "headache"),
    ("сделал 10 отжиманий", "workout", "отжимания"),
    ("присел 30 раз", "workout", "приседания"),
    ("пробежал 5 км", "workout", "бег"),
    ("съел тарелку борща", "meal", "Борщ"),
    ("потратил 1500 на продукты", "money", 1500.0),
    ("температура 38.5", "temperature", 38.5),
    ("выпил 2 литра воды", "water", 2000),
    ("настроение 8", "mood", 8),
    ("вешу 78", "weight", 78.0),
    ("почитал книгу", "habit", "read"),
    ("хочу выучить испанский", "goal", "испанский"),
    ("как прошел день: утром бегал", "diary_note", "бегал"),
]


def check_parse() -> None:
    for text, key, expected in CASES:
        draft = ai.parse(text, today=dt.date(2026, 12, 4))
        rows = draft.items.get(key, [])
        if not ok(bool(rows), "не разобрано: %r -> нет ключа %s" % (text, key)):
            continue
        row = rows[0]
        if isinstance(row, dict):
            got = str(row.get("sid") or row.get("name") or row.get("n") or row.get("kg")
                      or row.get("score") or row.get("celsius") or row.get("ml")
                      or row.get("habitId") or row.get("title") or "")
            got_value = (row.get("amount") or row.get("ml") or row.get("celsius")
                         or row.get("kg") or row.get("score"))
        else:
            got = str(row)
            got_value = None
        if isinstance(expected, (int, float)) and not isinstance(expected, bool):
            ok(got_value == expected or got == str(expected),
               "%r -> ожидалось %r, получено %r" % (text, expected, got_value or got))
        else:
            ok(expected.lower() in got.lower(),
               "%r -> ожидалось %r в %r" % (text, expected, got))


def check_noise() -> None:
    for text in ("привет", "как дела", ""):
        draft = ai.parse(text)
        ok(draft.empty, "%r должно быть пустым, а разобралось в %r" % (text, draft.items))
    draft = ai.parse("[Спор] А я считаю, что деньги важнее.")
    ok(draft.empty and draft.intent == "chat",
       "вопрос из клуба не должен попадать в записи")


# ---------------------------------------------------------------------------
# 2. Состояние проходит валидатор приложения
# ---------------------------------------------------------------------------

def check_state_saved() -> None:
    import userstate

    state: dict = {}
    for text in ("голова болит и температура 38.5", "сделал 10 отжиманий",
                 "потратил 1500 на продукты за день", "съел тарелку борща",
                 "настроение 7 и выпил 2 литра воды", "почитал книгу",
                 "вешу 78 и рост 182", "хочу выучить испанский",
                 "как прошел день: утром бегал, вечером читал"):
        ai.apply_draft(state, ai.parse(text, today=dt.date(2026, 12, 4)))

    raw = json.dumps(state, ensure_ascii=False)
    ok(len(raw.encode("utf-8")) < 65536, "состояние слишком большое: %d байт" % len(raw))
    cleaned = userstate.sanitize_state(copy.deepcopy(state))
    ok(isinstance(cleaned, dict), "sanitize_state вернул не словарь")
    text = json.dumps(cleaned, ensure_ascii=False)

    ok("headache" in text, "симптом пропал после валидатора")
    ok("отжимания" in text, "тренировка пропала после валидатора")
    ok("\"groceries\"" in text, "трата пропала после валидатора")
    ok("Борщ" in text, "еда пропала после валидатора")
    ok("diary" in cleaned, "дневник пропал после валидатора")
    ok("habits" in cleaned or "habitLog" in cleaned, "привычка пропала после валидатора")
    ok("goals" in cleaned, "цель пропала после валидатора")

    # Модули расширений: health2 / calories / finance должны пережить валидацию.
    mods = cleaned.get("modules") or {}
    ok("health2" in mods, "модуль health2 пропал после валидатора")
    ok("calories" in mods, "модуль calories пропал после валидатора")
    ok("finance" in mods, "модуль finance пропал после валидатора")

    # Повторная запись в тот же день не должна дублировать симптомы/настроение.
    before = json.dumps(cleaned, ensure_ascii=False)
    again = copy.deepcopy(cleaned)
    ai.apply_draft(again, ai.parse("ещё раз болит голова", today=dt.date(2026, 12, 4)))
    ok(json.dumps(again, ensure_ascii=False) == before or
       len((again.get("modules") or {}).get("health2", {}).get("symptoms", [])) == 1,
       "повторный симптом создал вторую запись за день")


# ---------------------------------------------------------------------------
# 3. Настройки помощника
# ---------------------------------------------------------------------------

def check_store() -> None:
    import assistant_store as st
    # Черновик живёт в памяти до нажатия «Сохранить», код одноразовый.
    for name in ("put_draft", "get_draft", "drop_draft", "save_to_app",
                 "handle_fact", "register", "menu_button"):
        ok(hasattr(st, name), "нет функции assistant_store.%s" % name)
    for name in ("ask_handler", "voice_handler", "save_callback", "cancel_callback"):
        ok(hasattr(st, name), "нет функции assistant_store.%s" % name)

    # Чужой/просроченный код не должен записывать фразу.
    draft = ai.parse("голова болит", today=dt.date(2026, 12, 4))
    code = st.put_draft(1, 2, "голова болит", draft)
    ok(isinstance(code, str) and len(code) >= 8, "код черновика слишком короткий")
    ok(st.get_draft(1, 2, code) is not None, "свой черновик не находится")
    ok(st.get_draft(1, 2, "9999999999") is None, "чужой код открывает черновик")
    ok(st.get_draft(1, 3, code) is None, "черновик чужого чата доступен")
    st.drop_draft(1, 2)
    ok(st.get_draft(1, 2, code) is None, "после отмены черновик остался")

    # Закрытый помощник не должен срабатывать на обычный текст.
    saved = dict(st._DRAFTS)
    try:
        st._DRAFTS.clear()
        ok(st.get_draft(1, 2, code) is None, "_DRAFTS не очищается")
    finally:
        st._DRAFTS.clear()
        st._DRAFTS.update(saved)


# ---------------------------------------------------------------------------
# 4. Бот
# ---------------------------------------------------------------------------

def check_bot_source() -> None:
    with open("bot.py", encoding="utf-8") as f:
        src = f.read()
    ok("/assist" in src, "в bot.py нет команды /assist")
    ok("assistant_store.handle_fact" in src,
       "bot.py не передаёт свободный текст помощнику")
    ok("assistant_store.router" in src,
       "bot.py не подключает обработчики помощника")
    import assistant_store
    ok(assistant_store.router.message.handlers,
       "роутер помощника пустой — /assist не зарегистрирован")
    ok("assistant_store.menu_button()" in src,
       "в главном меню бота нет кнопки помощника")
    with open("assistant_store.py", encoding="utf-8") as f:
        store_src = f.read()
    ok("ai.summary_html" in store_src, "бот не показывает разбор фразы")

    # Пользовательский текст не должен попадать в HTML без экранирования.
    ok("html.escape" in src, "bot.py нигде не экранирует текст")

    # ИИ-ассистент: обращение «Synapse» идёт в ИИ до старых помощников.
    for marker in ("ai_bot.should_handle_ai", "ai_bot.handle_ai_message",
                   "ai_bot.router", "ai_bot.cmd_ai", "ai_bot.cmd_stop_ai"):
        ok(marker in src, "нет подключения ИИ-ассистента в bot.py: %s" % marker)
    ok(src.index("ai_bot.should_handle_ai") < src.index("_try_quick_commands(message, text)"),
       "ИИ-обращение должно обрабатываться до быстрых команд")
    ok(src.index("ai_bot.should_handle_ai") < src.index("match_intent(text)"),
       "ИИ-обращение должно обрабатываться до match_intent")


# ---------------------------------------------------------------------------
# 5. Детерминированные модули — без внешних ИИ и сети; сеть только в llm.py
# ---------------------------------------------------------------------------

FORBIDDEN = re.compile(
    r"(openai|anthropic|gemini|gigachat|whisper|speechkit|yandexgpt|cohere|"
    r"api\.openai|generativelanguage)", re.I)


def check_no_llm() -> None:
    # Детерминированное ядро и старый помощник не должны знать про LLM/сеть:
    # без LLM приложение обязано работать как раньше.
    for name in ("ai.py", "assistant_store.py"):
        with open(name, encoding="utf-8") as f:
            src = f.read()
        ok(not FORBIDDEN.search(src),
           "%s содержит обращение к внешнему ИИ (детерминированный слой не должен зависеть от LLM)" % name)
        ok("requests" not in src and "httpx" not in src and "aiohttp" not in src,
           "%s делает сетевые запросы" % name)

    # Единственный сетевой клиент к LLM — llm.py; ai_chat.py и ai_bot.py
    # работают через него (и через подменяемые в тестах функции llm.chat/llm.achat).
    import llm  # noqa: F401  — импорт не должен требовать ключа/сети
    for name in ("ai_chat.py", "ai_bot.py"):
        with open(name, encoding="utf-8") as f:
            src = f.read()
        ok("httpx" not in src and "requests" not in src and "aiohttp" not in src,
           "%s не должен сам ходить в сеть — только через llm.py" % name)

    import llm
    ok(hasattr(llm, "chat") and hasattr(llm, "achat") and hasattr(llm, "LLMError"),
       "llm.py не предоставляет chat/achat/LLMError")
    s = llm.settings()
    ok(not ("key" in s and s.get("key")), "llm.settings() не должен раскрывать ключ")

    import ai_chat
    for name in ("answer", "answer_async", "normalize_action", "normalize_actions",
                 "apply_actions", "build_context", "router"):
        ok(hasattr(ai_chat, name), "нет ai_chat.%s" % name)
    # Действия валидируются: мусор и произвольные поля отбрасываются.
    bad, rejected = ai_chat.normalize_actions([
        {"type": "mood", "value": 99, "admin": True},
        {"type": "hack", "x": 1},
        {"type": "mood", "value": 7, "admin": True},
    ])
    ok(len(bad) == 1 and len(rejected) == 2, "normalize_actions не отсекает мусор")
    ok(bad and bad[0].get("value") == 7 and "admin" not in bad[0],
       "normalize_actions пропускает лишние поля")
    ok(ai_chat.fallback_answer({}, "почему я не могу уснуть?")["source"] == "fallback",
       "без LLM нет детерминированного ответа")


def main() -> int:
    check_parse()
    check_noise()
    check_state_saved()
    check_store()
    check_bot_source()
    check_no_llm()

    print("Проверок: %d" % CHECKS)
    if FAILS:
        for row in FAILS:
            print("FAIL:", row)
        print("ИТОГ: ПРОВАЛЕНО %d" % len(FAILS))
        return 1
    print("ИТОГ: ПОМОЩНИК РАБОТАЕТ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
