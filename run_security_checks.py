"""Единый прогон всех проверок проекта.

    cd life-os-backend
    python run_security_checks.py

Код возврата 0 = всё зелёное.
"""

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).parent
PY = sys.executable
# Node нужен для проверок, которые исполняют JS-модули, а не только
# смотрят на их синтаксис.
NODE = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"

CHECKS = [
    # Все тесты в одном процессе: ловит загрязнение окружения между
    # модулями (например, перезапись BOT_TOKEN другим тестовым файлом).
    ("Все тесты вместе (изоляция модулей)",
     [PY, "-m", "unittest", "test_security", "test_api", "test_bot",
      "test_payments_flow", "test_setup_env", "test_envload",
      "test_access", "test_userstate"]),
    ("Бэкенд: подпись initData, схемы, права", [PY, "-m", "unittest", "test_security"]),
    ("Бэкенд: маршруты, заголовки, CORS", [PY, "-m", "unittest", "test_api"]),
    ("Бот: тарифы, скидки, диалог, рефералы", [PY, "-m", "unittest", "test_bot"]),
    ("Платежи: идемпотентность и подмена суммы", [PY, "-m", "unittest", "test_payments_flow"]),
    ("Сохранение прогресса: санитизация", [PY, "-m", "unittest", "test_userstate"]),
    ("Бот: команды и кнопки зарегистрированы", [PY, "check_bot_commands.py"]),
    ("Схема БД: целостность и согласованность", [PY, "check_schema.py"]),
    ("SQL: разбор парсером PostgreSQL", [PY, "check_sql.py"]),
    ("Арена: логика, анти-чит, контент", [PY, "-m", "unittest", "test_arena"]),
    ("Арена: схема БД и константы", [PY, "check_arena_schema.py"]),
    ("Контент: целостность курсов и иконок", [PY, "check_content.py"]),
    ("Кодировка: нет испорченных файлов", [PY, "check_encoding.py"]),
    ("Фронтенд: синтаксис и XSS-пейлоады", [PY, "check_frontend.py"]),
    ("Фронтенд: синтаксис inline-скрипта (главный экран)", [PY, "check_inline_syntax.py"]),
    ("Фронтенд: отравленный localStorage", [PY, "check_loadstate.py"]),
    ("Фронтенд: целостность HTML и CSP", [PY, "check_html.py"]),
    ("Фронтенд: smoke-тест инициализации", [PY, "check_smoke.py"]),
    ("Модули js/: загрузка в песочнице", [NODE, "check_modules_load.js"]),
    ("Модули js/: видят состояние приложения", [NODE, "check_state_visibility.js"]),
    ("Согласие: окна и приём/отзыв", [NODE, "check_consent_ui.js"]),
    ("Модули js/: совместная работа без конфликтов", [NODE, "check_modules_integration.js"]),
    ("Дневник: абзацы клиент<->сервер", [NODE, "check_diary_roundtrip.js"]),
    ("Курсы: глубокий контент и схемы", [NODE, "check_deep_content.js"]),
    ("Курсы: разблокировка модулей и видео", [NODE, "check_modules.js"]),
    ("Курсы: воспроизведение видео и таймер", [NODE, "check_video_playback.js"]),
    ("Курсы: привязка видеороликов", [NODE, "check_video_binding.js"]),
    ("Арена: клиент в песочнице и XSS с сервера", [NODE, "check_arena_ui.js"]),
    ("Речь: базовый и дополнительный материал", [NODE, "check_vocab_extra.js"]),
    ("Новые модули: речь, здоровье, финансы, калории", [NODE, "check_new_modules.js"]),
    ("Курсы: зелёная отметка завершения", [NODE, "check_course_done_green.js"]),
    ("Клиент арены: экраны, таймер, пустой рейтинг", [NODE, "check_arena_ui.js"]),
    ("Главная: командный центр дня", [NODE, "check_home_ui.js"]),
    ("Редизайн финансов, коуча и калорий", [NODE, "check_redesign_layout.js"]),
    ("Здоровье: база состояний и детект", [NODE, "check_health_rules.js"]),
    ("Помощник: словари и новые факты", [PY, "check_assist_vocab.py"]),
    ("Помощник: разбор фраз и запись в приложение", [PY, "-m", "unittest", "test_assistant"]),
    ("Помощник: сквозная проверка", [PY, "check_assistant.py"]),
    # --- волна 1: финансы, коуч, онбординг, арена, тема, курсы, здоровье ---
    ("Финансы: плитки, категории, калькуляторы", [NODE, "check_finance_wave1.js"]),
    ("Коуч: советы, A/B, план", [NODE, "check_coach_wave1.js"]),
    ("Онбординг за 90 секунд", [NODE, "check_onboarding.js"]),
    ("Арена: поиск, раунды, пустые состояния", [NODE, "check_arena_wave1.js"]),
    ("Тема оформления: светлая и тёмная", [NODE, "check_theme.js"]),
    ("Иконки курсов и SVG-статусы", [NODE, "check_course_svg.js"]),
    ("План модулей курсов", [PY, "course_plan.py"]),
    ("Курсы: план и вопросы модулей приходят в приложение", [NODE, "check_courses_boot.js"]),
    ("Курсы: содержание модулей и вопросы", [PY, "check_course_content.py"]),
    ("Курсы: модули и их разблокировка", [PY, "check_course_modules.py"]),
    ("Курсы: сквозной сценарий прохождения", [PY, "check_course_flow.py"]),
    ("Курсы: модуль открывается объяснением своими словами", [NODE, "check_course_explain.js"]),
    ("Курсы: текст, подсказки и видео у каждого модуля", [NODE, "check_course_deep_extra.js"]),
    ("Здоровье: вкладки и детект в две группы", [NODE, "check_health_tabs.js"]),
    ("Объясни как ребёнку", [NODE, "check_explain.js"]),
    ("Объяснения: темы для всех модулей курсов", [NODE, "check_explain_topics.js"]),
    ("Энергия и серия дней", [NODE, "check_energy_streak.js"]),
    ("Главная: командный центр и пульс", [NODE, "check_home_wave1.js"]),
    ("Отчёты: день, месяц, год", [NODE, "check_reports.js"]),
    ("Отчёты: PDF-экспорт", [PY, "check_export_pdf.py"]),
    ("Отчёты: ежедневная сводка бота", [PY, "check_daily_brief.py"]),
    ("Курсы: 6..18 модулей по сложности темы (кроме английского)", [PY, "check_course_plan10.py"]),
    ("Коуч: вкладки без достижений", [NODE, "check_coach_tabs.js"]),
    ("Главная: панель уровней (hudbar)", [NODE, "check_hudbar.js"]),
    ("Калории и вода в разделе здоровья", [NODE, "check_calories_in_health.js"]),
    ("Здоровье: разметка по слотам вкладок", [PY, "check_health_live_dom.py"]),
    # Загрузка приложения целиком: главный inline-скрипт в фейковом DOM.
    # Эта проверка ловит «половина приложения не прогружается» — падение
    # инициализации из-за обращения к отсутствующему узлу разметки.
    ("Загрузка приложения: главный скрипт в фейковом DOM", [PY, "check_app_boot.py"]),
    # --- серверная проверка «объясни своими словами» ---
    ("Курсы: объясни своими словами — сервер", [PY, "-m", "unittest", "test_courses_explain"]),
]

# Строки, по которым печатаем краткую сводку
SUMMARY_PREFIXES = (
    "Ran ", "OK", "FAILED", "ALL ", "ВСЕ", "LOADSTATE", "HTML INTEGRITY",
    "SMOKE TEST", "FAILURES", "ПРОВАЛ", "ПРОБЛЕМЫ",
    "КЛИЕНТ АРЕНЫ", "ALL ARENA", "ARENA",
)

failed = []
for title, cmd in CHECKS:
    print("=" * 70)
    print(f"  {title}")
    print("=" * 70)
    r = subprocess.run(cmd, cwd=HERE, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    combined = ((r.stdout or "") + "\n" + (r.stderr or ""))
    lines = [ln for ln in combined.splitlines() if ln.strip()]
    quiet = [ln for ln in lines if not ln.startswith(("20", "[main]", "строка:"))]

    summary = None
    for ln in quiet:
        if ln.startswith(SUMMARY_PREFIXES):
            summary = ln
    if summary:
        print("  " + summary)
    else:
        for ln in quiet[-3:]:
            print("  " + ln)

    if r.returncode != 0:
        failed.append(title)
        for line in quiet[-15:]:
            print("  ! " + line)
    print()

print("=" * 70)
if failed:
    print("ПРОВАЛЫ:")
    for f in failed:
        print("  - " + f)
    sys.exit(1)
print(f"ВСЕ {len(CHECKS)} ПРОВЕРОК ПРОЙДЕНЫ")
