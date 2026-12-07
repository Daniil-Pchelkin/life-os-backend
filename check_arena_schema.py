"""Статическая сверка арены: arena.py <-> schema.sql <-> main.py.

Живого Postgres в окружении нет, поэтому проверяем то, что можно проверить
без него — и что раньше ловилось только в проде:

  1. Блок арены в schema.sql таки разбирается настоящим парсером PostgreSQL
     (pglast), как в check_sql.py; DDL идемпотентен (IF NOT EXISTS).
  2. Каждая таблица из arena.SCHEMA_TABLES реально создаётся в schema.sql.
  3. Каждая колонка, упомянутая в SQL-константах arena.py, существует в
     CREATE TABLE соответствующей таблицы. Это ловит опечатки
     (`host_delt` вместо `host_delta`), которые psycopg2 выдаст только в
     рантайме.
  4. Каждая колонка users.arena_* добавляется через ALTER TABLE users.
  5. Все %s-плейсхолдеры сбалансированы, нет f-строк в execute().
  6. Маркеры ARENA_CONTENT_START/END присутствуют и упорядочены.
  7. Структура BLITZ_BANK / SPAR_TOPICS / SLURS валидна (это то же, что
     проверит движок при импорте, но здесь — с понятным отчётом).
  8. Каждая функция arena.*, которую вызывает main.py, реально определена
     в arena.py (иначе AttributeError в рантайме, а не при деплое).
  9. Числовые константы согласованы между arena.py, schema.sql и main.py
     (стартовый рейтинг 1200, K=32/24 и т.п.).

Код возврата 0 = всё зелёное.

Запуск:
    cd life-os-backend
    python check_arena_schema.py
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

HERE = Path(__file__).parent

errors: list[str] = []


def fail(message: str) -> None:
    errors.append(message)


def section(title: str) -> None:
    print()
    print("-" * 70)
    print(title)
    print("-" * 70)


# ---------------------------------------------------------------------------
# Импорт arena.py: если модуль сломан, дальше проверять нечего.
# ---------------------------------------------------------------------------
try:
    import arena
except Exception as exc:  # noqa: BLE001
    print(f"КРИТИЧНО: arena.py не импортируется: {type(exc).__name__}: {exc}")
    sys.exit(1)

ARENA_SRC = (HERE / "arena.py").read_text(encoding="utf-8")
SCHEMA_SRC = (HERE / "schema.sql").read_text(encoding="utf-8")
MAIN_SRC = (HERE / "main.py").read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# 1. Синтаксис блока арены в schema.sql (настоящий парсер PostgreSQL).
# ---------------------------------------------------------------------------
section("1. Синтаксис SQL (парсер PostgreSQL)")

try:
    from pglast import parse_sql
    HAS_PGLAST = True
except ImportError:  # pragma: no cover — pglast есть в окружении проекта
    HAS_PGLAST = False
    print("  WARN: pglast не установлен — синтаксис SQL не проверяется")

#: Блок арены начинается с заголовка-маркера в файле, чтобы не зависить
#: от номера строки (файл растёт другими агентами).
ARENA_SQL_START = "-- АРЕНА «ПОЛИГОН»"
#: Блок арены КОНЧАЕТСЯ там, где начинаются таблицы других разделов
#: (прогресс курсов, промокоды и т. д.): без этой границы таблицы соседей
#: выглядели как «объявлены в schema.sql, но не в arena.SCHEMA_TABLES».
ARENA_SQL_END = "-- Модули курсов: проверка «объясни своими словами»"
if ARENA_SQL_START in SCHEMA_SRC:
    _start = SCHEMA_SRC.index(ARENA_SQL_START)
    _end = SCHEMA_SRC.find(ARENA_SQL_END, _start)
    arena_sql = SCHEMA_SRC[_start:_end if _end > 0 else len(SCHEMA_SRC)]
    print(f"  блок арены найден, {arena_sql.count(chr(10)) + 1} строк")
else:
    arena_sql = ""
    fail(f"в schema.sql нет блока арены ({ARENA_SQL_START!r})")

if HAS_PGLAST and arena_sql:
    # plpgsql-функции разбирает отдельно check_sql.py; в блоке арены их нет.
    try:
        statements = parse_sql(arena_sql)
        print(f"  разобрано выражений: {len(statements)}")
    except Exception as exc:  # noqa: BLE001
        fail(f"блок арены не разбирается парсером PostgreSQL: {exc}")

# Идемпотентность: повторный прогон schema.sql не должен падать.
if arena_sql:
    for match in re.finditer(r"CREATE TABLE (?!IF NOT EXISTS)(\w+)", arena_sql):
        fail(f"CREATE TABLE без IF NOT EXISTS: {match.group(1)}")
    for match in re.finditer(r"ADD COLUMN (?!IF NOT EXISTS)(\w+)", arena_sql):
        fail(f"ADD COLUMN без IF NOT EXISTS: {match.group(1)}")
    for match in re.finditer(r"CREATE INDEX (?!IF NOT EXISTS)(\w+)", arena_sql):
        fail(f"CREATE INDEX без IF NOT EXISTS: {match.group(1)}")
    # ADD CONSTRAINT требует предварительного DROP CONSTRAINT IF EXISTS.
    for match in re.finditer(r"ADD CONSTRAINT (\w+)", arena_sql):
        name = match.group(1)
        if f"DROP CONSTRAINT IF EXISTS {name}" not in arena_sql:
            fail(f"ADD CONSTRAINT {name} без DROP CONSTRAINT IF EXISTS пары")
    print("  идемпотентность DDL: проверена")

# ---------------------------------------------------------------------------
# 2. Таблицы из arena.py реально создаются в schema.sql.
# ---------------------------------------------------------------------------
section("2. Таблицы arena.py <-> schema.sql")

created_tables = set(re.findall(r"CREATE TABLE IF NOT EXISTS\s+(\w+)", arena_sql))
print(f"  таблиц в блоке арены : {len(created_tables)}")
print(f"  таблиц объявлено в py: {len(arena.SCHEMA_TABLES)}")

for table in arena.SCHEMA_TABLES:
    if table not in created_tables:
        fail(f"arena.SCHEMA_TABLES: таблица {table} не создаётся в schema.sql")
missing_declared = created_tables - set(arena.SCHEMA_TABLES)
if missing_declared:
    fail(f"в schema.sql создаются таблицы, которых нет в arena.SCHEMA_TABLES: "
         f"{sorted(missing_declared)}")


# ---------------------------------------------------------------------------
# 3. Колонки: разбираем CREATE TABLE и сверяем с SQL-строками arena.py.
# ---------------------------------------------------------------------------
section("3. Колонки в SQL-строках arena.py")

#: Служебные «колонки», которые не относятся к таблицам приложения.
NOT_COLUMNS = {
    "n", "id", "count", "row", "true", "false", "null", "now", "least", "greatest",
    "column_name", "coalesce", "current_date", "interval", "current_timestamp",
}


#: Колонки users, которые создаются ОСНОВНОЙ частью schema.sql (до блока
#: арены). Арена их читает и пишет, но не добавляет — поэтому для сверки
#: считаем их известными. Список ведётся здесь, а не угадывается: если
#: кто-то переименует users.telegram_id, проверка упадёт.
BASE_USERS_COLUMNS = (
    "telegram_id",
    "username",
    "total_xp",
    "streak_days",
    "duel_wins",
    "duel_losses",
    "last_active",
    "created_at",
    "broadcast_opt_in",
    "trial_started_at",
    "first_seen_at",
    "bonus_days",
)


def parse_table_columns(sql: str) -> dict[str, set[str]]:
    """Извлекает {таблица: {колонки}} из блока CREATE TABLE.

    Простой построчный разбор: имя колонки — первое слово строки внутри
    скобок. Этого достаточно: блок арены написан единым стилем, а полный
    SQL-парсер для этой задачи не нужен.
    """
    result: dict[str, set[str]] = {}
    for match in re.finditer(
        r"CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\((.*?)\n\);", sql, re.S
    ):
        table, body = match.group(1), match.group(2)
        columns: set[str] = set()
        for line in body.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("--"):
                continue
            word = re.match(r"([a-z_][a-z0-9_]*)\b", stripped)
            if not word:
                continue
            name = word.group(1)
            # Ключевые слова, которые начинают строку, — не колонки.
            if name in {"CONSTRAINT", "PRIMARY", "UNIQUE", "CHECK", "FOREIGN", "EXCLUDE"}:
                continue
            columns.add(name)
        result[table] = columns
    return result


schema_columns = parse_table_columns(arena_sql)
for table, columns in sorted(schema_columns.items()):
    print(f"  {table:20s}: {len(columns)} колонок")

# Все SQL-константы модуля: их и проверяем на упоминания колонок.
sql_constants = {
    name: value for name, value in vars(arena).items()
    if name.startswith("SQL_") and isinstance(value, str)
}

#: Определяем, к какой таблице обращается константа.
TABLE_PATTERNS = (
    ("arena_matches", r"\b(?:FROM|INTO|UPDATE)\s+arena_matches\b"),
    ("arena_answers", r"\b(?:FROM|INTO|UPDATE)\s+arena_answers\b"),
    ("arena_messages", r"\b(?:FROM|INTO|UPDATE)\s+arena_messages\b"),
    ("arena_judgements", r"\b(?:FROM|INTO|UPDATE)\s+arena_judgements\b"),
    ("arena_reports", r"\b(?:FROM|INTO|UPDATE)\s+arena_reports\b"),
    ("arena_blocks", r"\b(?:FROM|INTO|UPDATE)\s+arena_blocks\b"),
    ("arena_votes", r"\b(?:FROM|INTO|UPDATE)\s+arena_votes\b"),
    ("users", r"\b(?:FROM|INTO|UPDATE)\s+users\b"),
)

checked_columns = 0
for name, sql in sorted(sql_constants.items()):
    target = None
    for table, pattern in TABLE_PATTERNS:
        if re.search(pattern, sql):
            target = table
            break
    if target is None:
        continue

    # Берём идентификаторы, похожие на колонки: привязки k = v в SET,
    # список колонок в INSERT (...) и имена в SELECT ... FROM.
    candidates: set[str] = set()
    for group in re.findall(r"SET\s+(.*?)\s*WHERE", sql, re.S | re.I):
        for assignment in group.split(","):
            column = assignment.split("=")[0].strip().split(".")[-1]
            if re.fullmatch(r"[a-z_][a-z0-9_]*", column):
                candidates.add(column)
    insert_match = re.search(r"INSERT INTO \w+\s*\(([^)]*)\)", sql, re.S | re.I)
    if insert_match:
        for column in insert_match.group(1).split(","):
            column = column.strip().split(".")[-1]
            if re.fullmatch(r"[a-z_][a-z0-9_]*", column):
                candidates.add(column)
    select_match = re.search(r"SELECT\s+(.*?)\s+FROM", sql, re.S | re.I)
    if select_match:
        body = select_match.group(1)
        # Убираем подзапросы в скобках: их колонки проверяются отдельно.
        body = re.sub(r"\([^()]*\)", "", body)
        for column in body.split(","):
            column = column.strip()
            if "*" in column:
                continue
            column = column.split()[-1].split(".")[-1]
            if re.fullmatch(r"[a-z_][a-z0-9_]*", column):
                candidates.add(column)

    known = set(schema_columns.get(target, set()))
    if target == "users":
        # Базовые колонки users созданы ВЫШЕ блока арены (в основной части
        # schema.sql), поэтому здесь их тоже считаем известными: арена их
        # читает и пишет, но не создаёт.
        known |= set(BASE_USERS_COLUMNS)
        known |= set(arena.USERS_COLUMNS)
    if not known:
        fail(f"{name}: не найдено описание таблицы {target}")
        continue
    for column in sorted(candidates - known - NOT_COLUMNS):
        fail(f"{name}: колонки {column!r} нет в {target} (schema.sql)")
        checked_columns += 1

print(f"  проверено упоминаний колонок: {checked_columns and 'с ошибками' or 'OK'}")

# ---------------------------------------------------------------------------
# 4. Колонки users.arena_* добавляются через ALTER TABLE users.
# ---------------------------------------------------------------------------
section("4. users.arena_* (ALTER TABLE)")

for column in arena.USERS_COLUMNS:
    pattern = rf"ALTER TABLE users ADD COLUMN IF NOT EXISTS {re.escape(column)}\b"
    if not re.search(pattern, arena_sql):
        fail(f"нет {pattern!r} в блоке арены")
    else:
        print(f"  OK   users.{column}")

# Стартовый рейтинг в DEFAULT и в коде должны совпадать.
default_match = re.search(r"arena_rating INTEGER NOT NULL DEFAULT (\d+)", arena_sql)
if not default_match:
    fail("не найден DEFAULT для users.arena_rating")
elif int(default_match.group(1)) != arena.START_RATING:
    fail(f"стартовый рейтинг: SQL DEFAULT={default_match.group(1)} "
         f"!= arena.START_RATING={arena.START_RATING}")
else:
    print(f"  OK   стартовый рейтинг {arena.START_RATING} совпадает в SQL и Python")

# Границы рейтинга в CHECK и в коде.
range_match = re.search(r"arena_rating >= (\d+) AND arena_rating <= (\d+)", arena_sql)
if not range_match:
    fail("не найдено CHECK-ограничение диапазона arena_rating")
elif (int(range_match.group(1)), int(range_match.group(2))) != (arena.MIN_RATING, arena.MAX_RATING):
    fail(f"границы рейтинга: SQL={range_match.groups()} != py="
         f"({arena.MIN_RATING}, {arena.MAX_RATING})")
else:
    print(f"  OK   границы рейтинга {arena.MIN_RATING}..{arena.MAX_RATING} совпадают")

# ---------------------------------------------------------------------------
# 5. Плейсхолдеры и форматирование SQL.
# ---------------------------------------------------------------------------
section("5. Параметризация SQL (инъекции)")

bad_placeholders = 0
for name, sql in sql_constants.items():
    # Каждый %s — это ОДИН параметр. Проверяем, что в SQL нет «процентов
    # форматирования» Python: %(name)s, %d, %r и т.п. — они означают, что
    # строка собирается через % или .format, то есть данные попадают
    # В ТЕКСТ запроса. Одиночный %s — законный плейсхолдер psycopg2.
    if "%(" in sql:
        fail(f"{name}: именованные параметры не используем")
    if re.search(r"%[a-zA-Z]", sql.replace("%s", "")):
        fail(f"{name}: подстановка через %-форматирование в текст запроса")
    if "{:" in sql or "{}" in sql:
        fail(f"{name}: похоже на .format() в текст запроса")
print(f"  констант проверено: {len(sql_constants)}, проблем: {bad_placeholders}")

# В arena.py не должно быть f-строк или .format() внутри execute().
if re.search(r"execute\(\s*f[\"']", ARENA_SRC):
    fail("в arena.py есть execute() с f-строкой — путь к SQL-инъекции")
if re.search(r"execute\([^)\n]*\.format\(", ARENA_SRC):
    fail("в arena.py есть execute() с .format() — путь к SQL-инъекции")
if "eval(" in ARENA_SRC or "exec(" in ARENA_SRC:
    fail("в arena.py есть eval/exec — запрещено")
print("  arena.py: склейки SQL из данных не найдено")

# ---------------------------------------------------------------------------
# 6. Маркеры контента.
# ---------------------------------------------------------------------------
section("6. Маркеры генерируемого контента")

start_marker = ARENA_SRC.find("# ARENA_CONTENT_START")
end_marker = ARENA_SRC.find("# ARENA_CONTENT_END")
if start_marker == -1:
    fail("нет маркера ARENA_CONTENT_START")
if end_marker == -1:
    fail("нет маркера ARENA_CONTENT_END")
if start_marker != -1 and end_marker != -1:
    if start_marker > end_marker:
        fail("ARENA_CONTENT_START идёт ПОСЛЕ ARENA_CONTENT_END")
    else:
        block = ARENA_SRC[start_marker:end_marker]
        for name in ("BLITZ_BANK", "SPAR_TOPICS", "SLURS"):
            if name not in block:
                fail(f"{name} находится ВНЕ маркеров контента")
        print(f"  маркеры в порядке, блок {block.count(chr(10)) + 1} строк")
        # Логика не должна попасть в блок: генератор её сотрёт.
        for needle in ("def judge_debate", "def elo_update", "def submit_answer",
                       "def pick_questions", "def reconcile"):
            position = ARENA_SRC.find(needle)
            if start_marker < position < end_marker:
                fail(f"{needle} внутри генерируемого блока — генератор её сотрёт")

if "gen_arena_content.py" not in ARENA_SRC[:2500]:
    fail("в шапке arena.py нет предупреждения про gen_arena_content.py")

# ---------------------------------------------------------------------------
# 7. Структура контента.
# ---------------------------------------------------------------------------
section("7. Контент: банк вопросов и темы споров")

problems = arena.validate_content()
if problems:
    for problem in problems[:20]:
        fail(f"контент: {problem}")
    if len(problems) > 20:
        fail(f"контент: и ещё {len(problems) - 20} проблем")
else:
    print(f"  структура валидна: вопросов {len(arena.BLITZ_BANK)}, тем {len(arena.SPAR_TOPICS)}")

from collections import Counter

by_pillar = Counter(question.get("pillar") for question in arena.BLITZ_BANK)
print("  по векторам: " + ", ".join(f"{p}={n}" for p, n in sorted(by_pillar.items())))

# Для полного контента (150 вопросов) — расширенные требования к качеству.
# Заглушка (меньше 150) проходит базовую проверку структуры выше, но
# предупреждаем: в прод её отправлять нельзя.
if len(arena.BLITZ_BANK) < 150:
    print(f"  ВНИМАНИЕ: в банке {len(arena.BLITZ_BANK)} вопросов (< 150) — "
          "это заглушка, для прода запустите gen_arena_content.py --apply")
else:
    distribution = Counter(question.get("answer") for question in arena.BLITZ_BANK)
    print("  ответы: " + ", ".join(f"{a}:{n}" for a, n in sorted(distribution.items())))
    for pillar in arena.VALID_PILLARS:
        answers = Counter(q["answer"] for q in arena.BLITZ_BANK if q["pillar"] == pillar)
        total = sum(answers.values()) or 1
        worst = max(answers.values() or [0])
        if worst / total > 0.40:
            fail(f"вектор {pillar}: ответ {worst}/{total} — больше 40% на одну позицию")
    texts: set[str] = set()
    for question in arena.BLITZ_BANK:
        if question["q"] in texts:
            fail(f"повтор текста вопроса: {question['id']}")
        texts.add(question["q"])
    if len(arena.SPAR_TOPICS) < 40:
        fail(f"тем споров {len(arena.SPAR_TOPICS)} (< 40)")

# ---------------------------------------------------------------------------
# 8. Функции arena.*, которые вызывает main.py, реально существуют.
# ---------------------------------------------------------------------------
section("8. Вызовы arena.* из main.py")

used = set(re.findall(r"\barena\.([a-zA-Z_][a-zA-Z0-9_]*)", MAIN_SRC))
# 'py' — это упоминание ФАЙЛА «arena.py» в комментариях, а не вызов
# функции. Убираем заведомо не-атрибуты (имена файлов и модулей).
used -= {"py"}
defined = {name for name in dir(arena) if not name.startswith("__")}
missing = sorted(name for name in used if name not in defined)
if missing:
    for name in missing:
        fail(f"main.py вызывает arena.{name}, но в arena.py его нет")
else:
    print(f"  вызовов: {len(used)}, все определены в arena.py")

# И обратное: публичные функции из __all__ должны иметь докстринги —
# в этом проекте комментарий «почему так» не менее важен, чем код.
undocumented = [name for name in arena.__all__
                if callable(getattr(arena, name, None))
                and not (getattr(arena, name).__doc__ or "").strip()]
if undocumented:
    fail(f"без докстринга: {undocumented[:10]}")
else:
    print(f"  публичных функций с докстрингом: {len(arena.__all__)}")

# ---------------------------------------------------------------------------
# 9. Согласованность констант между модулями.
# ---------------------------------------------------------------------------
section("9. Константы domainа (arena.py <-> main.py <-> schema.sql)")

# Векторы — один список на весь проект.
main_pillars = re.search(r"VALID_PILLARS = \(([^)]+)\)", MAIN_SRC)
if main_pillars:
    listed = tuple(re.findall(r"\"([a-z_]+)\"", main_pillars.group(1)))
    if listed != arena.VALID_PILLARS:
        fail(f"VALID_PILLARS в main.py {listed} != в arena.py {arena.VALID_PILLARS}")
    else:
        print("  OK   VALID_PILLARS совпадает в main.py и arena.py")

# Вопросов в матче должно хватать по каждому вектору.
for pillar in arena.VALID_PILLARS:
    available = len(arena.bank_for(pillar))
    if available < arena.BLITZ_ROUNDS:
        fail(f"вектор {pillar}: {available} вопросов, а в матче {arena.BLITZ_ROUNDS}")

# MIN_ANSWER_MS из §5.
if arena.MIN_ANSWER_MS != 350:
    fail(f"MIN_ANSWER_MS={arena.MIN_ANSWER_MS}, по спецификации 350")
else:
    print(f"  OK   MIN_ANSWER_MS = 350")

# Квоты.
if arena.ARENA_MATCHES_PER_HOUR != 20:
    fail(f"ARENA_MATCHES_PER_HOUR={arena.ARENA_MATCHES_PER_HOUR}, по спецификации 20")
else:
    print("  OK   ARENA_MATCHES_PER_HOUR = 20")

# Стартовый рейтинг и K.
if (arena.START_RATING, arena.K_NEWBIE, arena.K_VETERAN) != (1200, 32, 24):
    fail("Эло: старт/K не совпадают со спецификацией (1200 / 32 / 24)")
else:
    print("  OK   Эло: 1200, K=32 до 10 матчей, затем 24")

# Раунды спора и лимиты сообщений.
if arena.SPAR_ROUNDS != 3 or arena.SPAR_MESSAGE_MAX != 600 or \
        arena.SPAR_THESIS_MAX != 1000 or arena.SPAR_MESSAGE_COOLDOWN_SEC != 60:
    fail("лимиты спора не совпадают со спецификацией (3 раунда, 600/1000 символов, 60 с)")
else:
    print("  OK   спор: 3 раунда, 600/1000 символов, 60 с")

# Награды §7: award_xp отказывает при XP > 500, поэтому реестр наград
# обязан в него укладываться.
rewards = [arena.XP_BLITZ_WIN, arena.XP_BLITZ_LOSS, arena.XP_BLITZ_DRAW, arena.XP_VOTE]
rewards += [value for _, value in arena.spar_xp("host", "host")]
if max(rewards) > 500:
    fail(f"награда {max(rewards)} XP > 500: award_xp её отвергнет")
else:
    print(f"  OK   награды в пределах award_xp (макс {max(rewards)})")

# Таблица множителей К: новичок до 10 матчей.
if arena.k_for(9) != 32 or arena.k_for(10) != 24:
    fail("k_for: граница 10 матчей работает неверно")
else:
    print("  OK   k_for: до 10 матчей K=32, затем 24")

# ---------------------------------------------------------------------------
# Итог.
# ---------------------------------------------------------------------------
print()
if errors:
    print(f"FAILED: {len(errors)} проблем(ы)")
    for error in errors:
        print("  - " + error)
    sys.exit(1)

print("ALL ARENA SCHEMA CHECKS PASSED")
