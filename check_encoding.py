"""Поиск файлов с испорченной кодировкой (двойное перекодирование).

Признак: русский текст выглядит как «РЎС…РµРјР°» — UTF-8 байты, прочитанные
как CP1251 и снова записанные в UTF-8. Такой файл открывается без ошибок,
но все русские строки в нём мусорные.

Скрипт ничего не меняет — только показывает список и проблемные строки.
"""

import re
from pathlib import Path

ROOT = Path(__file__).parent

# Типичные маркеры двойного перекодирования кириллицы
MARKERS = ["РЎ", "Рџ", "Рµ", "Рѕ", "С‚", "Р°"]

EXTENSIONS = {".py", ".sql", ".md", ".txt", ".example", ".yaml"}


def looks_broken(text: str) -> tuple[bool, int]:
    """Возвращает (испорчен, число подозрительных вхождений)."""
    count = 0
    for m in MARKERS:
        count += text.count(m)
    return count > 5, count


def main() -> int:
    files = [p for p in ROOT.rglob("*")
             if p.is_file()
             and (p.suffix in EXTENSIONS or p.name.startswith(".env"))
             and "__pycache__" not in str(p)
             and ".git" not in str(p)
             # сам скрипт содержит маркеры как литералы — пропускаем
             and p.name not in ("check_encoding.py", "fix_encoding.py")
             # мои рабочие выгрузки и бэкапы: служебные, не часть проекта
             and not p.name.startswith(("_", "_o_", " "))]

    broken = []
    for p in files:
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            broken.append((p, -1))
            continue
        bad, count = looks_broken(text)
        if bad:
            broken.append((p, count))

    if not broken:
        print(f"Проверено файлов: {len(files)}")
        print("Файлов с испорченной кодировкой нет")
        return 0

    print(f"Проверено файлов: {len(files)}")
    print(f"ИСПОРЧЕНЫ ({len(broken)}):")
    for p, count in broken:
        rel = p.relative_to(ROOT)
        print(f"  {rel}  (маркеров: {count})")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
