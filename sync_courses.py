"""Синхронизирует каталог курсов из фронтенда в базу и schema.sql.

Зачем
=====
Награда за курс хранится НА СЕРВЕРЕ (таблица `courses`), а не приходит
от клиента — это защита от накрутки XP. Поэтому каждый новый курс обязан
попасть в БД, иначе `/courses/complete` ответит «Unknown course» и XP
не начислится.

Канонический источник — массив COURSES в index.html. Скрипт:
  1. извлекает id/title/pillar/xp;
  2. переписывает сид-блок в schema.sql;
  3. применяет изменения в базу (если доступна).

Запуск:
    cd life-os-backend
    python sync_courses.py            # только schema.sql
    python sync_courses.py --apply    # ещё и в базу
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

import envload

envload.load_env()

import os  # noqa: E402

HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"
SCHEMA = Path(__file__).parent / "schema.sql"

START = "-- === COURSES_SEED_START ==="
END = "-- === COURSES_SEED_END ==="

COURSE_RE = re.compile(
    r'id:\s*"(c_[a-z0-9_]+)"[\s\S]{0,220}?'
    r'pillar:\s*"([a-z_]+)"[\s\S]{0,80}?'
    r'xp:\s*(\d+)'
)
TITLE_RE = re.compile(r'id:\s*"(c_[a-z0-9_]+)"[\s\S]{0,120}?title:\s*"((?:[^"\\]|\\.)*)"')


def sql_str(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def extract_courses() -> list[tuple[str, str, str, int]]:
    html = HTML.read_text(encoding="utf-8")
    blocks = re.findall(r"<script>([\s\S]*?)</script>", html)
    src = max(blocks, key=len)

    titles = {}
    for m in TITLE_RE.finditer(src):
        titles.setdefault(m.group(1), m.group(2).replace('\\"', '"'))

    courses = []
    seen = set()
    for m in COURSE_RE.finditer(src):
        cid, pillar, xp = m.group(1), m.group(2), int(m.group(3))
        if cid in seen:
            continue
        seen.add(cid)
        courses.append((cid, titles.get(cid, cid), pillar, xp))
    return courses


def build_sql(courses: list[tuple[str, str, str, int]]) -> str:
    lines = [
        START,
        "-- Сид-данные курсов. Сгенерировано sync_courses.py из COURSES",
        "-- во фронтенде. Вручную не править: значения должны совпадать,",
        "-- иначе награда на сервере разойдётся с приложением.",
        "",
        "INSERT INTO courses (course_id, title, pillar_name, xp_reward) VALUES",
    ]
    rows = []
    for cid, title, pillar, xp in courses:
        rows.append(f"    ({sql_str(cid)}, {sql_str(title[:160])}, {sql_str(pillar)}, {xp})")
    lines.append(",\n".join(rows))
    lines.append("ON CONFLICT (course_id) DO UPDATE")
    lines.append("    SET title = EXCLUDED.title,")
    lines.append("        pillar_name = EXCLUDED.pillar_name,")
    lines.append("        xp_reward = EXCLUDED.xp_reward,")
    lines.append("        is_active = TRUE;")
    lines.append(END)
    return "\n".join(lines)


def update_schema(sql_block: str) -> bool:
    text = SCHEMA.read_text(encoding="utf-8")
    start = text.find(START)
    end = text.find(END)

    if start != -1 and end != -1:
        text = text[:start] + sql_block + text[end + len(END):]
        SCHEMA.write_text(text, encoding="utf-8")
        print("сид-блок в schema.sql обновлён")
        return True

    # Первый запуск: заменяем «ручной» INSERT INTO courses ... ;
    manual = re.search(
        r"INSERT INTO courses \(course_id, title, pillar_name, xp_reward\) VALUES"
        r"[\s\S]*?ON CONFLICT \(course_id\) DO UPDATE[\s\S]*?;",
        text,
    )
    if manual:
        text = text[:manual.start()] + sql_block + text[manual.end():]
        SCHEMA.write_text(text, encoding="utf-8")
        print("старый сид заменён на сгенерированный")
        return True

    print("не найден блок курсов в schema.sql")
    return False


def apply_to_db(sql_block: str) -> int:
    url = envload.normalize_db_url(os.environ.get("DATABASE_URL", "").strip())
    if not url:
        print("DATABASE_URL не задан — пропускаю применение в базу")
        return 1

    import psycopg2

    # Сначала убираем строки-комментарии, и только потом режем по `;`.
    # Иначе первый «оператор» начинается с `--` и отбрасывается целиком —
    # именно так запрос молча не применялся.
    body_lines = [ln for ln in sql_block.splitlines()
                  if not ln.strip().startswith("--")]
    body = "\n".join(body_lines)
    stmts = [s.strip() for s in body.split(";") if s.strip()]
    if not stmts:
        print("нечего применять")
        return 1
    try:
        conn = psycopg2.connect(url, connect_timeout=25)
        conn.autocommit = True
    except Exception as e:  # noqa: BLE001
        print(f"не удалось подключиться: {type(e).__name__}: {str(e)[:150]}")
        return 1

    ok = 0
    try:
        for stmt in stmts:
            if not stmt:
                continue
            with conn.cursor() as cur:
                cur.execute("SET statement_timeout = '20s'")
                cur.execute(stmt)
            ok += 1
    finally:
        conn.close()
    print(f"в базу применено выражений: {ok}")
    return 0


def main() -> int:
    if not HTML.is_file():
        print(f"не найден {HTML}")
        return 1

    courses = extract_courses()
    print(f"курсов найдено во фронтенде: {len(courses)}")

    by_pillar: dict[str, int] = {}
    for _, _, pillar, _ in courses:
        by_pillar[pillar] = by_pillar.get(pillar, 0) + 1
    for p, n in sorted(by_pillar.items()):
        print(f"  {p}: {n}")

    sql_block = build_sql(courses)
    if not update_schema(sql_block):
        return 1

    if "--apply" in sys.argv:
        apply_to_db(sql_block)
    else:
        print("подсказка: запустите с --apply, чтобы записать в базу")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
