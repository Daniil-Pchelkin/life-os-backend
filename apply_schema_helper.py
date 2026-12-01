"""Разбор SQL-файла на отдельные выражения.

Выделено в отдельный модуль, чтобы apply_schema.py не тянул за собой
зависимости и чтобы разбор можно было протестировать.

Ключевые тонкости:
  * строки-комментарии (--) удаляются ДО разбиения, иначе `;` внутри
    комментария рвёт выражение (именно эта ошибка уже случалась);
  * `$$ ... $$` (тела plpgsql-функций) не должны разрезаться — внутри
    них есть собственные `;`;
  * `;` внутри строковых литералов не считается разделителем.
"""

from __future__ import annotations


def split_sql(sql: str) -> list[str]:
    """Разбивает SQL-скрипт на исполняемые выражения."""
    # 1) убираем строчные комментарии
    cleaned_lines = []
    for line in sql.splitlines():
        if line.strip().startswith("--"):
            continue
        cleaned_lines.append(line)
    sql = "\n".join(cleaned_lines)

    # 2) режем по `;` с учётом $$ и строк
    statements: list[str] = []
    buf: list[str] = []
    i = 0
    n = len(sql)
    in_dollar = False
    in_single = False

    while i < n:
        ch = sql[i]
        if not in_single and sql.startswith("$$", i):
            in_dollar = not in_dollar
            buf.append("$$")
            i += 2
            continue
        if ch == "'" and not in_dollar:
            in_single = not in_single
        if ch == ";" and not in_dollar and not in_single:
            text = "".join(buf).strip()
            if text and not _is_trivial(text):
                statements.append(text)
            buf = []
        else:
            buf.append(ch)
        i += 1

    tail = "".join(buf).strip()
    if tail and not _is_trivial(tail):
        statements.append(tail)
    return statements


def _is_trivial(text: str) -> bool:
    """Транзакционные управляющие выражения не нужны при autocommit."""
    if text.strip().upper() in ("BEGIN", "COMMIT", "START TRANSACTION"):
        return True
    lines = [ln for ln in text.splitlines() if ln.strip()]
    return not lines
