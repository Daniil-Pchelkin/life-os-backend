"""Восстанавливает файлы с двойным перекодированием кириллицы.

Как возникает порча
===================
PowerShell `Get-Content -Raw` без `-Encoding` читает UTF-8 файл как ANSI
(cp1251), получает «кракозябры» вида «РЎС…РµРјР°», а `Set-Content -Encoding
utf8` записывает уже их. Файл открывается, код работает, но все русские
строки становятся мусором.

Обратное преобразование
=======================
Испорченный текст S — это исходные UTF-8 байты, прочитанные как cp1251.
Значит: `S.encode('cp1251').decode('utf-8')` возвращает оригинал.

Скрипт проверяет, что после конверсии в тексте появились осмысленные
русские слова, и только тогда перезаписывает файл.
"""

from pathlib import Path

ROOT = Path(__file__).parent

TARGETS = ["check_frontend.py", "check_loadstate.py", "run_security_checks.py"]

# Слова, которые обязаны появиться после успешного восстановления
PROBES = ["Проверено", "Фронтенд", "Скрипт", "тест", "проверка", "курс"]


def convert(text: str) -> str | None:
    try:
        return text.encode("cp1251").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return None


def main() -> int:
    fixed = 0
    for name in TARGETS:
        path = ROOT / name
        if not path.is_file():
            print(f"нет файла: {name}")
            continue

        raw = path.read_text(encoding="utf-8")
        converted = convert(raw)
        if converted is None:
            print(f"{name}: конвертация невозможна (есть символы вне cp1251)")
            continue

        hits = sum(1 for p in PROBES if p in converted)
        if hits < 2:
            print(f"{name}: результат не похож на текст ({hits} совпадений) — пропуск")
            continue

        path.write_text(converted, encoding="utf-8")
        fixed += 1
        print(f"{name}: восстановлен ({hits} контрольных слов найдено)")

    print(f"\nИсправлено файлов: {fixed}")
    return 0 if fixed else 1


if __name__ == "__main__":
    raise SystemExit(main())
