"""Статическая проверка schema.sql и согласованности с main.py.

Живого Postgres в окружении нет, поэтому проверяем то, что можно проверить
без него: баланс кавычек/скобок, наличие всех таблиц, которые трогает
приложение, и соответствие сид-данных курсов фронтенду.
"""

import re
import sys

with open("schema.sql", encoding="utf-8") as f:
    sql = f.read()

errors = []

# 1) баланс $$-кавычек (plpgsql-функция)
if sql.count("$$") % 2 != 0:
    errors.append("нечётное число $$-делимитеров")
print(f"$$ delimiters: {sql.count('$$')}")

# 2) баланс скобок с вычетом строк и DLL-блоков
stripped = re.sub(r"\$\$.*?\$\$", "", sql, flags=re.S)
stripped = re.sub(r"'([^']|'')*'", "''", stripped)
depth = 0
for ch in stripped:
    if ch == "(":
        depth += 1
    elif ch == ")":
        depth -= 1
        if depth < 0:
            errors.append("лишняя закрывающая скобка")
            break
if depth != 0:
    errors.append(f"несбалансированные скобки: depth={depth}")
print(f"paren depth: {depth}")

# 3) BEGIN/COMMIT
if sql.count("BEGIN;") != sql.count("COMMIT;"):
    errors.append("BEGIN/COMMIT не парные")
print(f"BEGIN={sql.count('BEGIN;')} COMMIT={sql.count('COMMIT;')}")

# 4) таблицы, которые трогает приложение, должны существовать
with open("main.py", encoding="utf-8") as f:
    app_sql = f.read()
tables_used = set(re.findall(r"(?:FROM|JOIN|INTO|UPDATE)\s+([a-z_]+)", app_sql))
tables_defined = set(re.findall(r"CREATE TABLE IF NOT EXISTS\s+([a-z_]+)", sql))
# Системные каталоги PostgreSQL (pg_attribute и т.п.) — не таблицы приложения
SYSTEM_CATALOGS = {"pg_attribute", "pg_catalog", "pg_class", "pg_namespace",
                   "information_schema", "pg_backend_pid", "pg_stat_activity"}
used = {t for t in tables_used if t not in {"now", "interval"} and not t.startswith("pg_")}
if "information_schema" in used:
    used.discard("information_schema")
missing = used - tables_defined
print(f"tables used by app : {sorted(used)}")
print(f"tables defined     : {sorted(tables_defined)}")
if missing:
    errors.append(f"приложение обращается к отсутствующим таблицам: {sorted(missing)}")

# 5) сид курсов должен совпадать с COURSES во фронтенде.
# С 2026-12 данные курсов вынесены из index.html в js/data/courses/*.js и
# собираются в catalog.js (`npm run build:courses`). Читаем собранный каталог;
# если его нет — падаем обратно на index.html (старые версии фронтенда).
_catalog = "../life-os-frontend/js/data/courses/catalog.js"
_index = "../life-os-frontend/index.html"
try:
    with open(_catalog, encoding="utf-8") as f:
        fe = f.read()
except FileNotFoundError:
    with open(_index, encoding="utf-8") as f:
        fe = f.read()
fe_courses = {
    m.group(1): (m.group(2), int(m.group(3)))
    for m in re.finditer(
        r'id:\s*"(c_[a-z0-9_]+)"[\s\S]{0,200}?pillar:\s*"([a-z_]+)"[\s\S]{0,60}?xp:\s*(\d+)',
        fe,
    )
}
seed = {
    m.group(1): (m.group(2), int(m.group(3)))
    for m in re.finditer(
        r"\('(c_[a-z0-9_]+)',\s*'[^']*',\s*'([a-z_]+)',\s*(\d+)\)", sql
    )
}
print(f"frontend courses: {fe_courses}")
print(f"schema seed     : {seed}")
if fe_courses != seed:
    errors.append(f"сид курсов расходится с фронтендом: {fe_courses} != {seed}")

# 6) константа награды за тренировку совпадает в SQL и Python
sql_reward = re.search(r"CHECK \(xp_reward = (\d+)\)", sql)
py_reward = re.search(r"WORKOUT_XP_REWARD = (\d+)", app_sql)
if sql_reward and py_reward:
    if sql_reward.group(1) != py_reward.group(1):
        errors.append(
            f"награда за тренировку: SQL={sql_reward.group(1)} != py={py_reward.group(1)}"
        )
    print(f"workout reward matched: {sql_reward.group(1)}")
else:
    errors.append("не найдена константа награды за тренировку")

# 7) тарифы в payments.py должны совпадать с сидом в schema.sql
import payments  # noqa: E402

seed_plans = {
    m.group(1): (int(m.group(2)), int(m.group(3)))
    for m in re.finditer(
        r"\('(m\d+|forever)',\s*'[^']*',\s*(\d+),\s*(\d+),\s*(\d+)", sql
    )
}
py_plans = {p.plan_id: (p.months, p.price_kop) for p in payments.PLANS.values()}
print(f"schema plans : {seed_plans}")
print(f"python plans : {py_plans}")
if seed_plans != py_plans:
    errors.append(f"тарифы расходятся: SQL={seed_plans} != PY={py_plans}")

# базовая цена месяца тоже должна совпадать
base_sql = [m.group(3) for m in re.finditer(
    r"\('(m\d+|forever)',\s*'[^']*',\s*(\d+),\s*(\d+),\s*(\d+)", sql)]
if base_sql:
    # base_kop в SQL = месяцы * месячная цена без скидки
    for m in re.finditer(r"\('(m\d+|forever)',\s*'[^']*',\s*(\d+),\s*(\d+),\s*(\d+)", sql):
        plan = payments.get_plan(m.group(1))
        if plan and int(m.group(4)) != plan.base_kop:
            errors.append(f"base_kop для {m.group(1)}: SQL={m.group(4)} != PY={plan.base_kop}")
    print("base_kop matched")

if errors:
    print("\nFAILED:")
    for e in errors:
        print("  -", e)
    sys.exit(1)

print("\nALL SCHEMA CHECKS PASSED")
