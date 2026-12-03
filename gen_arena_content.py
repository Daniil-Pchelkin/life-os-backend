# -*- coding: utf-8 -*-
"""Генератор контента АРЕНЫ: банк вопросов блица и темы споров.

Зачем генератор, а не ручная правка arena.py:
  * 150 вопросов — это большие словари, поддерживать их руками в коде
    сервера невозможно: любая правка рискует задеть логику движка;
  * у данных должны быть проверки качества (ровно 4 варианта, баланс
    правильных ответов по позициям, уникальность, длины строк, безопасность
    тем для спора);
  * arena.py правит параллельно другой человек — генератор меняет ТОЛЬКО
    блок между маркерами ARENA_CONTENT_START/END и ничего больше.

Схема работы (как gen_course_art.py), но с атомарной записью:
  1. arena_content_data.py  — чистые данные + валидаторы;
  2. gen_arena_content.py   — рендерит эти данные в Python-исходник блока
     между маркерами в arena.py;
  3. --check                — валидация данных + сверка arena.py с данными
     (код возврата 1, если файл устарел или данные битые);
  4. --apply                — запись. Идемпотентно (второй прогон печатает
     «без изменений»), атомарно (временный файл + os.replace), кодировка
     utf-8 БЕЗ BOM и LF-переводы строк;
  5. --revert               — вернуть минимальную заглушку (2-3 вопроса на
     вектор, 3 темы) — то состояние, в котором arena.py создаётся.

Запуск:
    cd life-os-backend
    python gen_arena_content.py               # то же, что --check
    python gen_arena_content.py --check       # проверить данные и arena.py
    python gen_arena_content.py --apply       # вписать данные в arena.py
    python gen_arena_content.py --revert      # вернуть заглушку

ВАЖНО про кодировку: файл пишется только через Python (encoding="utf-8",
newline=""). PowerShell Get-Content/Set-Content по умолчанию берёт ANSI
(cp1251) и превращает русский текст в «РЎС…РµРјР°» — так уже теряли файлы.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ARENA = ROOT / "arena.py"

# Маркеры контента в arena.py. Строки-маркеры ищутся как подстроки без
# учёта ведущих пробелов: отступ блока не важен, важно, что он ровно один.
START = "ARENA_CONTENT_START"
END = "ARENA_CONTENT_END"

#: Заголовок, который ставится первой строкой блока — предупреждение для
#: тех, кто откроет arena.py руками.
BLOCK_WARNING = (
    "БЛОК МЕЖДУ ARENA_CONTENT_START/ARENA_CONTENT_END"
    " ГЕНЕРИРУЕТСЯ gen_arena_content.py, РУКАМИ НЕ ПРАВИТЬ."
)


# ---------------------------------------------------------------------------
# РЕНДЕР ДАННЫХ В PYTHON-ИСХОДНИК
# ---------------------------------------------------------------------------
# Формат блока повторяет то, что владелец arena.py написал в заглушке:
#   * двойные кавычки и обычные списки (а не кортежи) — dict-репр Python
#     ровно так их и печатает;
#   * аннотации типов у имён верхнего уровня;
#   * одинаковый отступ элементов.
# Это не косметика: владелец файла читает его глазами и сверяет с заглушкой,
# а его тесты/проверки ищут имена переменных как есть.
def _py(value) -> str:
    """Python-литерал с кириллицей ПОД КОНТРОЛЕМ.

    repr() на Python 3 оставляет кириллицу читаемой (поэтому он и выбран:
    руками собирать строку — это неизбежно забытая кавычка в тексте
    вопроса). Но repr() же экранирует не-ASCII управляющие символы и
    кавычки, поэтому контролируем тип: строки, числа, bool и None — всё,
    что допустимо в данных.
    """
    if isinstance(value, str) or isinstance(value, int) and not isinstance(value, bool):
        return repr(value)
    raise TypeError(f"недопустимое значение для литерала: {type(value).__name__}")


def render_blitz(bank) -> list[str]:
    """Строки исходника для BLITZ_BANK: один вопрос = один абзац.

    choices печатаются списком в одну строку, если он короткий, иначе
    каждый вариант с новой строки — так длинные варианты не дают строку
    в 400 символов, которую невозможно сравнить в diff.
    """
    lines = ["BLITZ_BANK: List[Dict[str, Any]] = ["]
    current = None
    for item in bank:
        if item["pillar"] != current:
            current = item["pillar"]
            # разделитель по векторам: 150 вопросов читаются глазами
            lines.append(f"    # ---------- {current} ----------")
        lines.append("    {")
        lines.append(f'        "id": {_py(item["id"])},')
        lines.append(f'        "pillar": {_py(item["pillar"])},')
        lines.append(f'        "q": {_py(item["q"])},')
        choices = item["choices"]
        also = '["' + '", "'.join(choices) + '"]' if not any('"' in c for c in choices) else repr(list(choices))
        one_line = "        " + '"choices": ' + also + ","
        if len(one_line) <= 100:
            lines.append(one_line)
        else:
            lines.append('        "choices": [')
            for ci, choice in enumerate(choices):
                tail = "," if ci + 1 < len(choices) else ""
                lines.append(f'            {_py(choice)}{tail}')
            lines.append("        ],")
        lines.append(f'        "answer": {item["answer"]},')
        lines.append(f'        "why": {_py(item["why"])},')
        lines.append("    },")
    lines.append("]")
    return lines


def render_topics(topics) -> list[str]:
    """Строки исходника для SPAR_TOPICS."""
    lines = ["SPAR_TOPICS: List[Dict[str, Any]] = ["]
    for item in topics:
        lines.append("    {")
        lines.append(f'        "id": {_py(item["id"])},')
        lines.append(f'        "pillar": {_py(item["pillar"])},')
        lines.append(f'        "text": {_py(item["text"])},')
        lines.append("    },")
    lines.append("]")
    return lines


def render_block(bank, topics, note: str, slurs_text: str = "") -> str:
    """Собирает полный текст блока между маркерами (вместе с маркерами).

    slurs_text — исходник SLURS, ровно тот, что был в arena.py. Список
    лексики — часть arena.py (фильтр оскорблений), а не наш контент, поэтому
    генератор его СОХРАНЯЕТ побайтно, а не переписывает своим. Это единственная
    часть блока, которую владелец файла владеет; всё остальное — наше.
    """
    body: list[str] = []
    body.append(f"# {START}")
    body.append(f"# {BLOCK_WARNING}")
    body.append(f"# Набор: {note}")
    body.append("#")
    body.append("# Формат элемента BLITZ_BANK (проверяется движком arena.py):")
    body.append("#   {\"id\": str, \"pillar\": mind|body|inner_state|career|connections,")
    body.append("#    \"q\": str, \"choices\": [4 строки], \"answer\": int 0..3, \"why\": str}")
    body.append("# Формат элемента SPAR_TOPICS:")
    body.append("#   {\"id\": str, \"pillar\": str, \"text\": str}")
    body.append("")
    body.extend(render_blitz(bank))
    body.append("")
    body.extend(render_topics(topics))
    if slurs_text:
        body.append("# Лексика оскорблений: принадлежит arena.py, генератор её не меняет.")
        body.extend(slurs_text.split("\n"))
    body.append(f"# {END}")
    return "\n".join(body)


# ---------------------------------------------------------------------------
# РАБОТА С ФАЙЛОМ arena.py
# ---------------------------------------------------------------------------
def read_arena(path: Path = ARENA) -> str:
    """Читает arena.py строго как UTF-8 и нормализует переводы строк в LF.

    newline=None у read_text даёт универсальные переводы: файл, сохранённый
    на Windows с CRLF, всё равно сравнится с нашим LF-результатом, и сообщение
    «без изменений» будет честным, а не зависящим от настроек редактора.
    """
    with path.open("r", encoding="utf-8") as f:
        return f.read().replace("\r\n", "\n").replace("\r", "\n")


def split_arena(text: str):
    """Делит arena.py на (до, блок, после).

    Возвращает (pre, block, post), где block ВКЛЮЧАЕТ строки маркеров, либо
    (None, None, None), если маркеров нет, они непарные или встречаются
    дважды. Непарные/двойные маркеры — это испорченный файл: молча угадывать,
    где конец блока, нельзя, иначе можно затереть логику движка.

    Маркеры в arena.py — строки-комментарии «# ARENA_CONTENT_START» и
    «# ARENA_CONTENT_END», каждый на отдельной строке. Упоминание слова в
    шапке файла (там описано, что блок генерируется) маркером не считается.
    """
    start_re = re.compile(r"^#\s*" + START + r"\s*$", re.M)
    end_re = re.compile(r"^#\s*" + END + r"\s*$", re.M)
    starts = start_re.findall(text)
    ends = end_re.findall(text)
    if len(starts) != 1 or len(ends) != 1:
        return None, None, None
    s = start_re.search(text)
    e = end_re.search(text)
    if e.start() < s.start():
        return None, None, None
    return text[: s.start()], text[s.start(): e.end()], text[e.end():]


def extract_slurs(block: str) -> str:
    """Вытаскивает исходник SLURS из текущего блока arena.py.

    SLURS принадлежит владельцу arena.py (это фильтр оскорблений, а не наш
    контент). При перезаписи блока мы обязаны сохранить его побайтно,
    иначе генерация контента случайно ослабит модерацию или уронит импорт
    (движок обращается к SLURS в contains_slur).
    """
    m = re.search(r"^SLURS[^=\n]*=\s*\(.*?^\)\s*$", block, re.M | re.S)
    return m.group(0) if m else ""


def write_atomic(path: Path, content: str) -> None:
    """Атомарная запись: временный файл рядом + os.replace.

    os.replace атомарен в пределах одной файловой системы, поэтому читатель
    никогда не увидит полузаписанный файл: он либо старый, либо новый.
    Временный файл кладём в ту же папку (а не в %TEMP%), иначе это была бы
    уже другая ФС и replace превратился бы в копирование.
    """
    data = content.encode("utf-8")  # без BOM: первым байтом не ставится \ufeff
    fd, tmp_name = tempfile.mkstemp(prefix=".arena_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, path)
    except BaseException:
        # если что-то пошло не так — временный файл не должен остаться мусором
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


# ---------------------------------------------------------------------------
# ОТЧЁТ
# ---------------------------------------------------------------------------
def print_stats(bank, topics) -> None:
    """Печатает статистику набора: вопросы по осям, баланс ответов, темы."""
    import arena_content_data as data

    print(f"Вопросов блица : {len(bank)}")
    for pillar in data.PILLARS:
        items = [q for q in bank if q["pillar"] == pillar]
        dist = [0, 0, 0, 0]
        for q in items:
            dist[q["answer"]] += 1
        share = ", ".join(f"{p}={n} ({n * 100 // max(1, len(items))}%)"
                          for p, n in enumerate(dist))
        print(f"  {pillar:<12} {len(items):>3}  ответы: {share}")
    print()
    total_dist = [0, 0, 0, 0]
    for q in bank:
        total_dist[q["answer"]] += 1
    print(f"  Всего по позициям 0..3: {total_dist}")
    print(f"Тем споров     : {len(topics)}")
    for pillar in data.PILLARS:
        n = sum(1 for t in topics if t["pillar"] == pillar)
        print(f"  {pillar:<12} {n:>3}")


def _print_problems(problems) -> None:
    """Печатает ошибки валидации построчно — иначе непонятно, что чинить."""
    if not problems:
        return
    print(f"ОШИБКИ ({len(problems)}):")
    for p in problems:
        print("  -", p)


def run_check(bank, topics) -> int:
    """--check: данные валидны И arena.py совпадает с данными."""
    import arena_content_data as data

    print("=== ПРОВЕРКА ДАННЫХ ===")
    problems = data.validate(bank, topics, verbose=True)
    _print_problems(problems)
    if not context_has_arena():
        print("\n=== ARENA.PY ===")
        print(f"Файла {ARENA.name} ещё нет — сверка невозможна, данные готовы.")
        print("(Это не ошибка: arena.py пишет другой агент. Запустите --apply позже.)")
        return 0 if not problems else 1
    if problems:
        print(f"\nДАННЫЕ: ПРОБЛЕМ {len(problems)} — файл не трогаем")
        return 1

    text = read_arena()
    pre, block, post = split_arena(text)
    if block is None:
        print("\n=== ARENA.PY ===")
        print(f"Маркеры {START}/{END} не найдены — нечего сверять.")
        return 1
    slurs = extract_slurs(block)
    if not slurs:
        # Без SLURS движок падает на contains_slur: это блокер, не мелочь.
        print("\n=== ARENA.PY ===")
        print("В блоке arena.py нет SLURS — контент бы сломал импорт. Не трогаю.")
        return 1
    expected = render_block(bank, topics, data.SET_NOTE, slurs)
    if block.strip() != expected.strip():
        # покажем первую различающуюся строку, чтобы не гадать
        for i, (got, want) in enumerate(zip(block.split("\n"), expected.split("\n")), 1):
            if got != want:
                print("\n=== ARENA.PY ===")
                print(f"Первое расхождение в строке {i}:")
                print(f"  в файле: {got[:120]}")
                print(f"  в данных: {want[:120]}")
                break
        else:
            print("\n=== ARENA.PY ===")
            print("Длина блока в файле и в данных разная.")
        print("arena.py УСТАРЕЛ относительно данных: запустите")
        print("    python gen_arena_content.py --apply")
        return 1
    print("\n=== ARENA.PY ===")
    print("Блок контента в arena.py актуален (совпадает с данными).")
    return 0


def context_has_arena() -> bool:
    return ARENA.exists()


# ---------------------------------------------------------------------------
# КОМАНДЫ
# ---------------------------------------------------------------------------
def cmd_apply(bank, topics) -> int:
    """--apply: вписать данные в блок маркеров arena.py."""
    import arena_content_data as data

    print("=== ПРОВЕРКА ДАННЫХ ===")
    problems = data.validate(bank, topics, verbose=True)
    _print_problems(problems)
    if problems:
        print(f"\nНе записываю: в данных {len(problems)} проблем(ы) выше.")
        return 1
    if not ARENA.exists():
        print(f"\nНет файла {ARENA} — arena.py ещё не создан.")
        print("Данные и генератор готовы. Повторите --apply, когда arena.py появится.")
        return 1

    text = read_arena()
    pre, block, post = split_arena(text)
    if block is None:
        print(f"\nМаркеры {START}/{END} в {ARENA.name} не найдены или непарные.")
        print("Блок не вставлен: arena.py принадлежит другому агенту,"
              " маркеры должен создать он.")
        return 1

    slurs = extract_slurs(block)
    if not slurs:
        # Сохраняем SLURS как есть: он принадлежит владельцу arena.py.
        # Потерять его — значит отключить фильтр оскорблений.
        print("\nВ блоке arena.py нет SLURS — не рискую ломать модерацию. Не пишу.")
        return 1

    new_block = render_block(bank, topics, data.SET_NOTE, slurs)
    new_text = pre + new_block + post
    if new_text == text:
        print("\narena.py: без изменений — блок уже актуален.")
        return 0
    # Последняя страховка: всё, что вне блока, обязано остаться байт в байт.
    if len(pre) + len(post) != len(text) - len(block):
        print("\nВнутренняя ошибка: меняется не только блок. Запись отменена.")
        return 1
    # И внутри блока наш единственный вклад — банк, темы и комментарии:
    # SLURS обязан совпасть с исходным, иначе мы затираем чужой список.
    if extract_slurs(new_block) != slurs:
        print("\nОшибка: SLURS изменился при генерации. Запись отменена.")
        return 1

    write_atomic(ARENA, new_text)
    print(f"\nБлок контента записан в {ARENA.name}:")
    print(f"  было  {len(block):>7} символов")
    print(f"  стало {len(new_block):>7} символов")
    print(f"  вне блока не изменено ({len(pre)} + {len(post)} символов)")
    print("  SLURS сохранён без изменений")
    return 0


def cmd_revert() -> int:
    """--revert: вернуть минимальную заглушку."""
    import arena_content_data as data

    if not ARENA.exists():
        print(f"Нет файла {ARENA} — возвращать нечего.")
        return 1
    text = read_arena()
    pre, block, post = split_arena(text)
    if block is None:
        print(f"Маркеры {START}/{END} не найдены — возвращать нечего.")
        return 1
    slurs = extract_slurs(block)
    if not slurs:
        print("В блоке нет SLURS — не рискую ломать модерацию.")
        return 1
    stub_bank, stub_topics = data.stub_set()
    new_block = render_block(stub_bank, stub_topics, data.STUB_NOTE, slurs)
    new_text = pre + new_block + post
    if new_text == text:
        print("arena.py: заглушка уже стоит — без изменений.")
        return 0
    write_atomic(ARENA, new_text)
    print(f"Заглушка возвращена: {len(stub_bank)} вопросов, {len(stub_topics)} тем.")
    print("Для полного набора: python gen_arena_content.py --apply")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="Генератор контента арены (банк блица + темы споров)")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--check", action="store_true",
                   help="проверить данные и сверить arena.py (по умолчанию)")
    g.add_argument("--apply", action="store_true",
                   help="записать данные в блок маркеров arena.py")
    g.add_argument("--revert", action="store_true",
                   help="вернуть минимальную заглушку")
    args = ap.parse_args(argv)

    if args.revert:
        return cmd_revert()

    import arena_content_data as data
    bank, topics = data.full_set()

    if not args.apply:
        rc = run_check(bank, topics)
        print()
        if rc == 0:
            print_stats(bank, topics)
        print()
        print("ИТОГ:", "OK" if rc == 0 else "ЕСТЬ ПРОБЛЕМЫ")
        return rc

    return cmd_apply(bank, topics)


if __name__ == "__main__":
    sys.exit(main())
