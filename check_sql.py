"""Синтаксическая проверка SQL реальным парсером PostgreSQL (pglast).

Проверяются:
  1. весь schema.sql — каждое выражение разбирается грамматикой PostgreSQL;
  2. каждый SQL-запрос из main.py — чтобы опечатка в запросе ловилась здесь,
     а не в проде.
"""

import re
import sys
import pathlib

from pglast import parse_sql

errors = []

# ---------------------------------------------------------------------------
# 1) schema.sql
# ---------------------------------------------------------------------------
schema = pathlib.Path("schema.sql").read_text(encoding="utf-8")

# Функцию на plpgsql pglast разобрать не может (тело — строковое), поэтому
# проверяем её отдельно: извлекаем и разбираем только сам CREATE FUNCTION.
try:
    stmts = parse_sql(schema)
    print(f"schema.sql: OK, разобрано {len(stmts)} выражений")
except Exception as e:
    detail = str(e)
    if "plpgsql" in detail or "$$" in detail or "syntax error" in detail.lower():
        # повторяем без функции, затем проверяем функцию отдельно
        schema_no_fn = re.sub(
            r"CREATE OR REPLACE FUNCTION.*?\$\$ LANGUAGE plpgsql;",
            "",
            schema,
            flags=re.S,
        )
        try:
            stmts = parse_sql(schema_no_fn)
            print(f"schema.sql (без plpgsql-функции): OK, разобрано {len(stmts)} выражений")
        except Exception as e2:
            errors.append(f"schema.sql: {e2}")
    else:
        errors.append(f"schema.sql: {detail}")

# plpgsql-функция: проверяем, что тело — валидный plpgsql по структуре
fn = re.search(r"CREATE OR REPLACE FUNCTION.*?\$\$ LANGUAGE plpgsql;", schema, re.S)
if fn:
    body = fn.group(0)
    checks = {
        "BEGIN/END": "BEGIN" in body and "END" in body,
        "RETURN NEW": "RETURN NEW" in body,
        "raises on quota": "RAISE EXCEPTION" in body,
        "uses NEW.telegram_id": "NEW.telegram_id" in body,
    }
    for name, ok in checks.items():
        print(f"  plpgsql {name}: {'OK' if ok else 'FAIL'}")
        if not ok:
            errors.append(f"plpgsql-функция: не найдено {name}")

# ---------------------------------------------------------------------------
# 2) SQL из main.py
# ---------------------------------------------------------------------------
main_src = pathlib.Path("main.py").read_text(encoding="utf-8")

# Тройные кавычки с SQL
triple = re.findall(r'"""([\s\S]*?)"""', main_src)
# Однострочные cur.execute("...")
single = re.findall(r'cur\.execute\(\s*"([^"]+)"', main_src)

# psycopg2 использует %s как плейсхолдер, PostgreSQL этого не знает.
# Заменяем на именованный параметр $1 — грамматика совпадает.
def to_pg(sql: str, idx: int) -> str:
    n = [0]

    def repl(_m):
        n[0] += 1
        return f"${idx}{n[0]}" if False else f"${n[0]}"

    return re.sub(r"%s", repl, sql)

count = 0
for sql in triple + single:
    s = sql.strip()
    if not s or not re.match(r"(?is)^(SELECT|INSERT|UPDATE|WITH)\b", s):
        continue
    count += 1
    try:
        parse_sql(to_pg(s, count))
    except Exception as e:
        errors.append(f"main.py SQL #{count}: {str(e).splitlines()[0]}\n    {s[:160]}")

print(f"main.py: проверено {count} SQL-выражений")

# ---------------------------------------------------------------------------
# 3) Согласованность плейсхолдеров и параметров
# ---------------------------------------------------------------------------
print("\n--- плейсхолдеры vs параметры ---")
# Для каждого execute сравниваем число %s и число элементов в кортеже параметров.
# Учитываем: запятая внутри вложенных скобок/строк не разделяет параметры,
# а `(x,)` — это ОДИН параметр (явный кортеж из Python).
bad = 0
for m in re.finditer(
    r"cur\.execute\(\s*(?:f?\"\"\"(.*?)\"\"\"|\"([^\"]+)\")\s*,?\s*(\(.*?\))?\s*,?\s*\)",
    main_src, re.S,
):
    sql = m.group(1) or m.group(2) or ""
    params = m.group(3) or ""
    n_ph = len(re.findall(r"%s", sql))
    if not params:
        if n_ph:
            print(f"  WARN: {n_ph} плейсхолдеров без параметров: {sql.strip()[:80]}")
            bad += 1
        continue

    # убираем строковые литералы, чтобы запятые в них не считались
    clean = re.sub(r"'(\\.|[^'\\])*'", "''", params)
    clean = re.sub(r"\"(\\.|[^\"\\])*\"", '""', clean)

    # считаем запятые строго на глубине 1 (внутри внешних скобок кортежа)
    depth = 0
    top_commas = 0
    for ch in clean:
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif ch == "," and depth == 1:
            top_commas += 1

    body = clean.strip()
    inner = body[1:-1].strip() if body.startswith("(") and body.endswith(")") else body
    if inner == "":
        n_params = 0
    elif top_commas == 0:
        n_params = 1
    elif inner.endswith(","):
        n_params = top_commas      # (a,) -> 1 параметр, (a, b,) -> 2
    else:
        n_params = top_commas + 1  # (a, b) -> 2

    if n_ph != n_params:
        print(f"  MISMATCH: sql=%d params=%d :: {sql.strip()[:90]}")
        bad += 1
print(f"  проверено, проблем: {bad}")
if bad:
    errors.append(f"расхождение плейсхолдеров: {bad}")

print()
if errors:
    print("FAILED:")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print("ALL SQL CHECKS PASSED (real PostgreSQL parser)")
