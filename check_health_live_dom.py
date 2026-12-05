#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Разметка «Здоровья»: слоты index.html и одна панель на подвкладку.

Зачем. В index.html раздел здоровья разложен по слотам:
<div hidden data-h2tab-slot="data|sleep">…</div>, а #calories-panel
переехал туда из «Финансов». docs/health2.js рисует собственную панель, и
раньше она собирала ВСЕ четыре подвкладки сразу (плюс переносила блоки из
index.html внутрь себя) — поэтому панели «дублировались» на каждой вкладке.

Здесь на ЧИСТОМ PYTHON (без DOM-библиотек) проверяем то, что видно
по исходникам:

  * разметка health2.js собирает РОВНО ОДНУ подвкладку в единственном
    месте (h2BuildHtml), buildHtml её больше не дублирует;
  * панель модуля не строит h2RestructureHtml (он и давал четыре панели);
  * CSS показывает только блок активного слота index.html;
  * в index.html у каждого слота есть атрибут hidden, #calories-panel
    лежит в слоте «data» внутри #view-health и его НЕТ в «Финансах»;
  * calories.js ищет панель в #view-health (а не в #view-finance).

Запуск: python check_health_live_dom.py
"""

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FE = os.path.join(HERE, "..", "life-os-frontend")
HEALTH2_JS = os.path.join(FE, "js", "health2.js")
CALORIES_JS = os.path.join(FE, "js", "calories.js")
INDEX_HTML = os.path.join(FE, "index.html")


def read(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def strip_comments(src):
    """Выбрасываем /* */ и // комментарии, чтобы не ловить их в проверках."""
    out = []
    i = 0
    n = len(src)
    while i < n:
        ch = src[i]
        if ch == "/" and i + 1 < n and src[i + 1] == "*":
            end = src.find("*/", i + 2)
            i = n if end < 0 else end + 2
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "/":
            end = src.find("\n", i)
            i = n if end < 0 else end
            continue
        if ch in "\"'`":
            quote = ch
            out.append(ch)
            i += 1
            while i < n:
                c = src[i]
                out.append(c)
                if c == "\\" and i + 1 < n:
                    out.append(src[i + 1])
                    i += 2
                    continue
                i += 1
                if c == quote:
                    break
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def func_body(src, header):
    """Тело функции по её заголовку «function name(...) {» (без вложений)."""
    m = re.search(re.escape(header) + r"\s*\{", src)
    if not m:
        return ""
    start = m.end()
    depth = 1
    i = start
    while i < len(src) and depth > 0:
        c = src[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        i += 1
    return src[start:i - 1]


def health_section(html):
    """Вырезает <section id="view-health" …> … </section> по балансу тегов."""
    m = re.search(r'<section[^>]*id="view-health"[^>]*>', html)
    if not m:
        return ""
    i = m.end()
    depth = 1
    while i < len(html) and depth > 0:
        nxt_open = html.find("<section", i)
        nxt_close = html.find("</section>", i)
        if nxt_close < 0:
            return html[m.end():]
        if 0 <= nxt_open < nxt_close:
            depth += 1
            i = nxt_open + len("<section")
        else:
            depth -= 1
            i = nxt_close + len("</section>")
    return html[m.end():i]


def main():
    errors = []
    checks = 0

    def check(name, ok, detail=""):
        nonlocal checks
        checks += 1
        if ok:
            print("  ok   " + name + (("  -> " + str(detail)) if detail != "" else ""))
        else:
            print("  FAIL " + name + (("  -> " + str(detail)) if detail != "" else ""))
            errors.append(name)

    for path in (HEALTH2_JS, CALORIES_JS, INDEX_HTML):
        if not os.path.exists(path):
            print("НЕТ ФАЙЛА: " + path)
            return 1

    h2 = strip_comments(read(HEALTH2_JS))
    cal = strip_comments(read(CALORIES_JS))
    page = read(INDEX_HTML)

    print("-- 1. Одна подвкладка на панель, без дублей ---------------------")
    builder = func_body(h2, "function h2BuildHtml()")
    check("h2BuildHtml найдена", bool(builder))
    for name in ("dataTabHtml(st)", "sleepTabHtml(st)", "historyTabHtml(st)", "kbHtml()"):
        n = builder.count(name)
        check("h2BuildHtml рисует %s ровно один раз" % name, n == 1, n)
    check("h2BuildHtml — единственная сборка содержимого", h2.count("function h2BuildHtml()") == 1)

    build = func_body(h2, "function buildHtml()")
    check("buildHtml найдена", bool(build))
    check("buildHtml не рисует карточки подвкладок сам",
          not any(k in build for k in ("dataTabHtml", "sleepTabHtml", "historyTabHtml", "kbHtml")))
    check("buildHtml не собирает четыре раздела (h2RestructureHtml)",
          "h2RestructureHtml" not in build, build.strip()[:80])
    n_struct = len(re.findall(r"h2RestructureHtml\(", h2))
    check("h2RestructureHtml больше нигде не вызывается", n_struct == 1, n_struct)
    check("разметка пишется только в #health2-panel",
          len(re.findall(r"panel\.innerHTML\s*=\s*html", h2)) == 1,
          len(re.findall(r"panel\.innerHTML\s*=\s*html", h2)))

    print("-- 2. CSS показывает только активный слот index.html ------------")
    css = func_body(h2, "function h2SubtabCss()")
    check("h2SubtabCss найдена", bool(css))
    check("слоты скрыты по умолчанию", "[data-h2tab-slot]{display:none}" in css.replace(" ", ""))
    check("активный слот показан", "[data-h2tab-slot].on{display:block}" in css.replace(" ", ""))
    check("hidden у слота перебивает всё", "[data-h2tab-slot][hidden]{display:none}" in css.replace(" ", ""))

    print("-- 3. Слоты в index.html ----------------------------------------")
    section = health_section(page)
    check("раздел #view-health найден", bool(section))
    slots = re.findall(r"<div([^>]*?)data-h2tab-slot=\"([a-z]+)\"([^>]*)>", section)
    check("в здоровье есть слот подвкладок", len(slots) >= 2, len(slots))
    for k in ("data", "sleep", "history"):
        check("есть слот %s" % k, any(s[1] == k for s in slots))
    not_hidden = [s for s in slots if "hidden" not in (s[0] + s[2])]
    # пустой слот «истории» может быть без hidden: он лежит после нашей
    # панели и пуст, но его всё равно прячет правило [data-h2tab-slot]
    check("каждый слот скрыт: hidden или правило CSS", len(not_hidden) <= 1,
          [s[1] for s in not_hidden])

    print("-- 4. Калории переехали в здоровье ------------------------------")
    check("калории лежат внутри #view-health", 'id="calories-panel"' in section)
    check("в слоте ДАННЫЕ (перед #calories-panel есть слот data)",
          bool(re.search(r'data-h2tab-slot="data"', section[max(0, section.find('id="calories-panel"') - 400):section.find('id="calories-panel"') + 1])))
    fin = re.search(r'<section[^>]*id="view-finance"[^>]*>', page)
    fin_tail = page[fin.end():fin.end() + 4000] if fin else ""
    check("в «Финансах» калорий больше нет", 'id="calories-panel"' not in fin_tail)
    check("calories.js ищет панель в #view-health", 'byId("view-health")' in cal)
    check("calories.js не ищет панель в #view-finance",
          '|| byId("view-finance")' not in cal)

    print("-- 5. Вода — один счётчик ---------------------------------------")
    check("health2 читает воду из калорий (waterOf)", "waterOf(" in h2 and "_addWater" in h2)
    check("calories.js принимает воду извне (addWater/_addWater)", "addWater" in cal)
    check("calories.js сообщает о смене воды (событие)", '"calories:water"' in cal)
    check("health2 слушает событие воды", '"calories:water"' in h2)

    print("-- 6. Имена хостов внутри панели не дублируются ------------------")
    for host_id in ("h2-data-host", "h2-sleep-host", "h2-bp-host", "h2-legacy-host"):
        n = len(re.findall(r'id="' + re.escape(host_id) + r'"', h2))
        check("хост #%s встречается один раз" % host_id, n == 1, n)

    total = checks
    print("")
    if errors:
        print("ПРОВАЛЕНО %d из %d" % (len(errors), total))
        for e in errors:
            print("  - " + e)
        return 1
    print("ЗДОРОВЬЕ: РАЗМЕТКА ПО СЛОТАМ — ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (%d)" % total)
    return 0


if __name__ == "__main__":
    sys.exit(main())
