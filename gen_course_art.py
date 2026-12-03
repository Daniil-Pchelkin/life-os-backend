"""Генератор обложек курсов: красивый SVG-арт + SMIL-анимация.

Зачем скрипт, а не ручная правка index.html:
  * картинок много (все ключи ART_ICONS x 2 вида: обложка курса и картинка урока);
  * каждая — строка в несколько килобайт, руками их не поддерживать;
  * внешние URL запрещены CSP (img-src 'self' data:), поэтому арт рисуется
    кодом и вшивается как data-URI.

Что делает:
  1. читает index.html (UTF-8, без BOM);
  2. берёт список ключей из const ART_ICONS — ни один ключ не может
     остаться без картинки (проверка на это есть в конце);
  3. рисует каждому ключу сцену: фон-подложка -> свечение -> объект -> детали,
     и добавляет 1-2 SMIL-анимации;
  4. вставляет результат между маркерами NEW_ART_ENGINE_START/END:
        * сцену на каждый ключ: обычную и статичную (без анимации);
        * genArtUri / genScene — сборку data:URI через encodeURIComponent;
        * courseArt2 (обложка 720x220) и lessonArt2 (картинка урока 720x200);
        * обёртку, которая переводит вызовы courseArt(...) на courseArt2(...);
  5. проверяет итог: лимит длины URI, покрытие ключей, стабильность
     (повторный запуск даёт побайтно тот же файл), прирост размера.

Почему SMIL, а не CSS: картинка живёт в <img src="data:image/svg+xml,...">,
и SMIL-анимации внутри такого документа работают. Пользовательская настройка
«уменьшить движение» уважается: при prefers-reduced-motion отдаётся статичная
сцена, где все фигуры остаются в видимом (конечном) состоянии.

Запуск:
    cd life-os-backend
    python gen_course_art.py            # только отчёт, файл не трогаем
    python gen_course_art.py --apply    # записать блок в index.html
    python gen_course_art.py --revert   # вернуть исходные маркеры-пустышки
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HTML = ROOT.parent / "life-os-frontend" / "index.html"

START_MARK = "// === NEW_ART_ENGINE_START ==="
END_MARK = "// === NEW_ART_ENGINE_END ==="
# Строка, перед которой блок создаётся, если маркеров ещё нет.
ANCHOR = "function courseArt(kind, line1, line2, accent) {"
# Отступ блока: тот же, что у остального кода в <script>.
INDENT = "        "

MAX_URI = 14000          # предел длины ОДНОГО data-URI
MAX_BLOCK = 300 * 1024   # предел на весь вставляемый блок

BASE_ACC = "#e2be7d"     # янтарь проекта (цвет по умолчанию)
TEXT_HI = "#f5dfb0"
TEXT_MID = "#cbbf9c"
TEXT_LO = "#8a8272"
BG_DEEP = "#07070a"


# ---------------------------------------------------------------------------
# Палитра
# ---------------------------------------------------------------------------
def _twinkle(x: int, y: int, r: int, delay: float = 0) -> str:
    """Звёздочка-искра: четыре луча плюс мягкая дымка, дышит свечением."""
    return (
        f'<g transform="translate({x},{y})">'
        f'<path d="M0-{r} C{r * .18:.1f}-{r * .18:.1f} {r * .18:.1f}-{r * .18:.1f} {r} 0'
        f' C{r * .18:.1f} {r * .18:.1f} {r * .18:.1f} {r * .18:.1f} 0 {r}'
        f' C-{r * .18:.1f} {r * .18:.1f} -{r * .18:.1f} {r * .18:.1f} -{r} 0'
        f' C-{r * .18:.1f} -{r * .18:.1f} -{r * .18:.1f} -{r * .18:.1f} 0-{r}Z" fill="#fff" fill-opacity=".9"/>'
        f'<circle cx="0" cy="0" r="{r * .9:.1f}" fill="#fff" fill-opacity=".16"/>'
        f'<animate attributeName="opacity" values=".25;1;.25" dur="4s" begin="{delay}s" repeatCount="indefinite"/>'
        f'</g>'
    )


def _glowfield(dur: float = 5) -> str:
    """Цветное «облако света» за объектом: даёт глубину фону сцены."""
    return ('<circle cx="58" cy="56" r="50" fill="{A}" fill-opacity=".22">'
            f'<animate attributeName="opacity" values=".6;1;.6" dur="{dur}s" repeatCount="indefinite"/></circle>')


def _orbit(dur: float = 26) -> str:
    """Тонкая пунктирная орбита вокруг центра сцены + бегущая искра."""
    r = '<circle cx="60" cy="60" r="50" fill="none" stroke="{A}" stroke-opacity=".2" stroke-width=".8" stroke-dasharray="2.5 7">{spin(%s)}</circle>' % dur
    return r + '\n' + _twinkle(10, 34, 4) + '\n' + _twinkle(110, 86, 3.5, 2)


def pal(accent: str) -> dict:
    """Полупрозрачные производные акцента.

    Сцены рисуются слоями с fill-opacity: одна и та же геометрия читается
    на любом фоне, а цвет задаётся вектором курса.
    """
    return {
        "a": accent,
        "f": f'fill="{accent}"',
        "fd": f'fill="{accent}" fill-opacity="0.5"',
        "fl": f'fill="{accent}" fill-opacity="0.2"',
        "fx": f'fill="{accent}" fill-opacity="0.09"',
        "s": f'stroke="{accent}"',
    }


# ---------------------------------------------------------------------------
# СВ-инструменты анимации (SMIL). Одно место — один стиль на все сцены.
# Циклы 3.4-5 с: медленно, без мерцающих миганий.
# ---------------------------------------------------------------------------
def pulse(dur: float = 4, lo: float = 0.25, hi: float = 1) -> str:
    """Мягкое дыхание прозрачности — главный способ оживить свечение."""
    return (f'<animate attributeName="opacity" values="{lo};{hi};{lo}"'
            f' dur="{dur}s" repeatCount="indefinite"/>')


def draw(dur: float = 4, at: float = 0.55) -> str:
    """Появление линии: штрих «прорисовывается», потом держится."""
    return (f'<animate attributeName="stroke-dashoffset" values="0" dur="{dur}s"'
            f' keyTimes="0;{at};1" repeatCount="indefinite"/>')


def spin(dur: float = 8) -> str:
    """Вращение вокруг локального нуля (рядом нужен <g transform="translate(..)">)."""
    return (f'<animateTransform attributeName="transform" type="rotate"'
            f' values="0;360" dur="{dur}s" repeatCount="indefinite"/>')


def dash_line(total: int, dur: float = 4, at: float = 0.6) -> str:
    """Анимация «линия прочерчивается» для пути длиной total."""
    return (f'<animate attributeName="stroke-dashoffset" values="{total};0;0"'
            f' keyTimes="0;{at};1" dur="{dur}s" repeatCount="indefinite"/>')


# ---------------------------------------------------------------------------
# Сцены ключей. Каждая функция получает палитру и возвращает SVG-фрагмент
# для области 0 0 120 120. Цвета берутся ТОЛЬКО из палитры, чтобы
# один и тот же рисунок работал для всех пяти векторов.
# Композиция: главный объект темы + 2-3 слоя деталей + 1-2 анимации.
# ---------------------------------------------------------------------------
def _book(p: dict) -> str:
    """Стопка книг с раскрытой страницей сверху."""
    c = p["a"]
    return (
        f'<rect x="22" y="86" width="76" height="10" rx="2" fill="{c}" fill-opacity=".18" stroke="{c}" stroke-opacity=".55"/>'
        f'<rect x="26" y="74" width="68" height="10" rx="2" fill="{c}" fill-opacity=".26" stroke="{c}" stroke-opacity=".7"/>'
        f'<rect x="30" y="62" width="60" height="10" rx="2" fill="{c}" fill-opacity=".34" stroke="{c}" stroke-opacity=".85"/>'
        f'<path d="M60 56C50 48 38 46 28 50L28 58C38 54 50 56 60 62Z" fill="{c}" fill-opacity=".45" stroke="{c}" stroke-opacity=".9"/>'
        f'<path d="M60 56C70 48 82 46 92 50L92 58C82 54 70 56 60 62Z" fill="{c}" fill-opacity=".45" stroke="{c}" stroke-opacity=".9"/>'
        f'<g stroke="{c}" stroke-opacity=".75" stroke-width="1.4" stroke-linecap="round"><path d="M34 52 52 55M34 56 50 59M68 55 86 52M70 59 86 56"/></g>'
        f'<g><path d="M60 24V46" stroke="{c}" stroke-width="2" stroke-linecap="round"/>{pulse(4, .35)}</g>'
        f'<circle cx="24" cy="30" r="2" fill="{c}" fill-opacity=".8">{pulse(4, .15, .95)}</circle>'
        f'<circle cx="96" cy="34" r="2.5" fill="{c}" fill-opacity=".8">{pulse(4, .95, .15)}</circle>'
    )


def _portico(p: dict) -> str:
    """Дворец памяти: античный портик с колоннами."""
    c = p["a"]
    cols = "".join(
        f'<rect x="{x}" y="48" width="8" height="42" fill="{c}" fill-opacity=".25" stroke="{c}" stroke-opacity=".8"/>'
        f'<rect x="{x - 2}" y="45" width="12" height="4" fill="{c}" fill-opacity=".5"/>'
        f'<rect x="{x - 2}" y="89" width="12" height="4" fill="{c}" fill-opacity=".5"/>'
        for x in (26, 46, 66, 86)
    )
    return (
        f'<path d="M18 44 60 20 102 44Z" fill="{c}" fill-opacity=".22" stroke="{c}" stroke-opacity=".9"/>'
        f'<path d="M26 42 60 26 94 42Z" fill="none" stroke="{c}" stroke-opacity=".45"/>'
        f'<rect x="16" y="44" width="88" height="4" fill="{c}" fill-opacity=".55"/>'
        f'<rect x="14" y="94" width="92" height="5" fill="{c}" fill-opacity=".45"/>'
        f'<rect x="10" y="99" width="100" height="5" fill="{c}" fill-opacity=".3"/>'
        + cols
        + f'<ellipse cx="60" cy="72" rx="20" ry="15" fill="{c}" fill-opacity=".14">{pulse(4.2, .22, .8)}</ellipse>'
        + f'<circle cx="60" cy="14" r="2.5" fill="{c}">{pulse(3.6, .2)}</circle>'
    )


def _eye(p: dict) -> str:
    """Схема глаза с лучами зрения и сканирующим лучом."""
    c = p["a"]
    rays = "".join(
        f'<path d="M60 60 {x} {y}" stroke="{c}" stroke-opacity=".35" stroke-width="1.2"/>'
        for x, y in ((14, 18), (60, 6), (106, 18), (12, 60), (108, 60))
    )
    return (
        f'<path d="M14 60C34 30 86 30 106 60C86 90 34 90 14 60Z" fill="{c}" fill-opacity=".1" stroke="{c}" stroke-opacity=".9" stroke-width="2"/>'
        f'<g><circle cx="60" cy="60" r="17" fill="{c}" fill-opacity=".22" stroke="{c}" stroke-opacity=".9"/>'
        f'<circle cx="60" cy="60" r="9" fill="{c}" fill-opacity=".75"/>{pulse(3.8, .5)}</g>'
        f'<circle cx="56" cy="55" r="3" fill="#fff" fill-opacity=".75"/>'
        f'<g>{rays}<animate attributeName="opacity" values=".15;.7;.15" dur="4.4s" repeatCount="indefinite"/></g>'
        f'<g transform="translate(60,60)"><path d="M0 -32V-20" stroke="{c}" stroke-opacity=".9" stroke-width="2" stroke-linecap="round"/>{spin(5)}</g>'
    )


def _puzzle(p: dict) -> str:
    """Мозаика: сетка паззлов, один элемент подсвечен."""
    c = p["a"]
    cells = "".join(
        f'<rect x="{x}" y="{y}" width="26" height="26" rx="4" fill="{c}" fill-opacity="{op}" stroke="{c}" stroke-opacity=".55"/>'
        for x, y, op in ((18, 18, ".06"), (48, 18, ".1"), (78, 18, ".06"),
                         (18, 48, ".1"), (78, 48, ".1"),
                         (18, 78, ".06"), (48, 78, ".1"), (78, 78, ".06"))
    )
    return (
        cells
        + f'<g><rect x="45" y="45" width="32" height="32" rx="4" fill="{c}" fill-opacity=".5" stroke="{c}" stroke-width="2"/>'
          f'<circle cx="61" cy="45" r="5" fill="{c}" fill-opacity=".8"/>{pulse(3.8, .4)}</g>'
        f'<circle cx="31" cy="61" r="3" fill="{c}" fill-opacity=".8">{pulse(4.6, .15, .9)}</circle>'
        f'<circle cx="91" cy="61" r="3" fill="{c}" fill-opacity=".8">{pulse(4.6, .9, .15)}</circle>'
    )


def _breath(p: dict) -> str:
    """Концентрические волны дыхания: круги расходятся на вдохе, сжимаются."""
    c = p["a"]
    rings = "".join(
        f'<ellipse cx="60" cy="60" rx="{rx}" ry="{ry}" fill="none" stroke="{c}" stroke-width="1.6">'
        f'<animate attributeName="rx" values="{rx};{rx + 16};{rx}" dur="5s" repeatCount="indefinite"/>'
        f'<animate attributeName="ry" values="{ry};{ry + 10};{ry}" dur="5s" repeatCount="indefinite"/>'
        f'<animate attributeName="opacity" values=".9;.25;.9" dur="5s" repeatCount="indefinite"/>'
        f'</ellipse>'
        for rx, ry in ((44, 30), (32, 22), (20, 14))
    )
    return (
        f'<path d="M60 60C44 46 32 50 34 64 36 76 50 78 60 68Z" fill="{c}" fill-opacity=".16"/>'
        f'<path d="M60 60C76 46 88 50 86 64 84 76 70 78 60 68Z" fill="{c}" fill-opacity=".16"/>'
        + rings
        + f'<circle cx="60" cy="60" r="7" fill="{c}" fill-opacity=".85">{pulse(5, .6)}</circle>'
        + f'<g stroke="{c}" stroke-opacity=".5" stroke-width="1.5" stroke-linecap="round"><path d="M30 104H44M52 104H60M68 104H90"/></g>'
    )


def _scale(p: dict) -> str:
    """Весы: коромысло качается, чаши ищут равновесие (сравнение и выбор)."""
    c = p["a"]
    cup = f'fill="{c}" fill-opacity=".28" stroke="{c}" stroke-opacity=".85"'
    return (
        f'<rect x="56" y="30" width="8" height="66" fill="{c}" fill-opacity=".3" stroke="{c}" stroke-opacity=".8"/>'
        f'<rect x="36" y="96" width="48" height="6" rx="2" fill="{c}" fill-opacity=".5"/>'
        f'<g transform="translate(60,34)"><g>'
        f'<animateTransform attributeName="transform" type="rotate" values="-7;7;-7" dur="5s" repeatCount="indefinite"/>'
        f'<path d="M-38 0H38" stroke="{c}" stroke-width="2.4" stroke-linecap="round"/>'
        f'<circle cx="0" cy="0" r="4" fill="{c}"/>'
        f'<path d="M-38 0V10M38 0V10" stroke="{c}" stroke-opacity=".7" stroke-width="1.5"/>'
        f'<path d="M-52 10H-24L-29 26H-47Z" {cup}/>'
        f'<path d="M24 10H52L47 26H29Z" {cup}/>'
        f'</g></g>'
        f'<circle cx="60" cy="34" r="1.8" fill="{c}">{pulse(3.6, .3)}</circle>'
    )


def _target(p: dict) -> str:
    """Мишень с траекторией попадания."""
    c = p["a"]
    return (
        f'<circle cx="58" cy="62" r="38" fill="none" stroke="{c}" stroke-opacity=".35" stroke-width="1.6"/>'
        f'<circle cx="58" cy="62" r="26" fill="none" stroke="{c}" stroke-opacity=".5" stroke-width="1.6"/>'
        f'<circle cx="58" cy="62" r="14" fill="none" stroke="{c}" stroke-opacity=".7" stroke-width="1.6"/>'
        f'<circle cx="58" cy="62" r="6" fill="{c}" fill-opacity=".9">{pulse(3.4, .45)}</circle>'
        f'<path d="M14 22C40 18 62 36 70 50" fill="none" stroke="{c}" stroke-width="2" stroke-linecap="round" stroke-dasharray="90" stroke-dashoffset="90" opacity=".85">{dash_line(90, 4.4, .55)}</path>'
        f'<g stroke="{c}" stroke-opacity=".6" stroke-width="1.5" stroke-linecap="round"><path d="M58 8V20M58 104V92M4 62H16M100 62H112"/></g>'
    )


def _speech(p: dict) -> str:
    """Два облака диалога: ответ приходит с задержкой."""
    c = p["a"]
    dots = f'<g fill="{c}" fill-opacity=".85"><circle cx="32" cy="39" r="3"/><circle cx="45" cy="39" r="3"/><circle cx="58" cy="39" r="3"/></g>'
    dots2 = f'<g fill="{c}" fill-opacity=".85"><circle cx="62" cy="83" r="3"/><circle cx="75" cy="83" r="3"/><circle cx="88" cy="83" r="3"/></g>'
    return (
        f'<rect x="14" y="22" width="62" height="34" rx="10" fill="{c}" fill-opacity=".2" stroke="{c}" stroke-opacity=".9"/>'
        f'<path d="M28 56 30 68 42 56Z" fill="{c}" fill-opacity=".35" stroke="{c}" stroke-opacity=".9"/>'
        + dots
        + f'<g><rect x="44" y="66" width="62" height="34" rx="10" fill="{c}" fill-opacity=".28" stroke="{c}" stroke-opacity=".9"/>'
          f'<path d="M92 100 90 112 78 100Z" fill="{c}" fill-opacity=".35" stroke="{c}" stroke-opacity=".9"/>'
          + dots2 + pulse(4.6, .45) + '</g>'
        + f'<circle cx="42" cy="62" r="2.5" fill="{c}">{pulse(4.6, .1, .9)}</circle>'
    )


def _compass(p: dict) -> str:
    """Компас с розой ветров: стрелка крутится, север подсвечен."""
    c = p["a"]
    return (
        f'<circle cx="60" cy="60" r="42" fill="{c}" fill-opacity=".06" stroke="{c}" stroke-opacity=".85" stroke-width="2"/>'
        f'<circle cx="60" cy="60" r="33" fill="none" stroke="{c}" stroke-opacity=".35" stroke-dasharray="3 6"/>'
        f'<g stroke="{c}" stroke-opacity=".55" stroke-width="1.4"><path d="M60 18V25M60 102V95M18 60H25M102 60H95"/></g>'
        f'<g transform="translate(60,60)"><g>{spin(14)}'
        f'<path d="M0-32 8-6 0 0-8-6Z" fill="{c}" fill-opacity=".85"/>'
        f'<path d="M0 32 8 6 0 0-8 6Z" fill="{c}" fill-opacity=".3"/>'
        f'<path d="M-32 0-6 8 0 0-6-8Z" fill="{c}" fill-opacity=".3"/>'
        f'<path d="M32 0 6 8 0 0 6-8Z" fill="{c}" fill-opacity=".3"/>'
        f'</g></g>'
        f'<circle cx="60" cy="60" r="4" fill="{c}">{pulse(4, .5)}</circle>'
    )


def _clock(p: dict) -> str:
    """Циферблат: секундная стрелка идёт, риски поворачиваются."""
    c = p["a"]
    tick = f'<path d="M60 14V21M60 106V99M14 60H21M106 60H99M28 28 33 33M92 92 87 87M92 28 87 33M28 92 33 87" stroke="{c}" stroke-opacity=".6" stroke-width="1.6"/>'
    return (
        f'<circle cx="60" cy="60" r="44" fill="{c}" fill-opacity=".07" stroke="{c}" stroke-opacity=".9" stroke-width="2"/>'
        f'<g transform="translate(60,60)">'
        f'<g><g>{tick}</g>{spin(60)}</g>'
        f'<path d="M0 0V-26" stroke="{c}" stroke-opacity=".85" stroke-width="2.6" stroke-linecap="round"/>'
        f'<g><path d="M0 0 17-13" stroke="{c}" stroke-width="1.8" stroke-linecap="round"/>{spin(9)}</g>'
        f'<circle cx="0" cy="0" r="3.4" fill="{c}"/>'
        f'</g>'
    )


def _bolt(p: dict) -> str:
    """Молния энергии: разряд мерцает, линии поля бегут к ней."""
    c = p["a"]
    return (
        f'<ellipse cx="60" cy="60" rx="30" ry="38" fill="{c}" fill-opacity=".1">{pulse(3.6, .25, .9)}</ellipse>'
        f'<path d="M68 16 38 62H57L50 104 82 52H62L72 16Z" fill="{c}" fill-opacity=".3" stroke="{c}" stroke-opacity=".95" stroke-width="2.2" stroke-linejoin="round">{pulse(3.6, .6)}</path>'
        f'<g stroke="{c}" stroke-opacity=".45" stroke-width="1.4" stroke-linecap="round"><path d="M12 34 24 40M108 34 96 40M12 86 24 80M108 86 96 80"><animate attributeName="stroke-opacity" values=".15;.65;.15" dur="4.2s" repeatCount="indefinite"/></path></g>'
    )


def _shield(p: dict) -> str:
    """Щит с галочкой: контур светится, защита на месте."""
    c = p["a"]
    return (
        f'<path d="M60 12 96 26V58C96 82 78 100 60 108 42 100 24 82 24 58V26Z" fill="{c}" fill-opacity=".14" stroke="{c}" stroke-opacity=".95" stroke-width="2.4" stroke-linejoin="round"/>'
        f'<path d="M60 20 88 31V58C88 76 74 91 60 98 46 91 32 76 32 58V31Z" fill="none" stroke="{c}" stroke-opacity=".35"/>'
        f'<path d="M44 58 55 69 77 45" fill="none" stroke="{c}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">{pulse(4, .55)}</path>'
        f'<circle cx="60" cy="8" r="2.5" fill="{c}">{pulse(4.4, .2)}</circle>'
    )


def _moon(p: dict) -> str:
    """Полумесяц и мерцающие звёзды: ночь, покой, сон."""
    c = p["a"]
    return (
        f'<circle cx="58" cy="58" r="42" fill="{c}" fill-opacity=".06">{pulse(5, .5)}</circle>'
        f'<path d="M70 18A42 42 0 1 0 70 98 33 33 0 1 1 70 18Z" fill="{c}" fill-opacity=".75" stroke="{c}" stroke-opacity=".9" stroke-width="1.5"/>'
        f'<g fill="{c}">'
        f'<path d="M96 28 98 33 103 35 98 37 96 42 94 37 89 35 94 33Z">{pulse(3.8, .25)}</path>'
        f'<path d="M102 66 103.6 70 107.6 71.6 103.6 73.2 102 77.2 100.4 73.2 96.4 71.6 100.4 70Z">{pulse(3.8, 1, .25)}</path>'
        f'<circle cx="26" cy="26" r="2">{pulse(4.6, .2, .95)}</circle>'
        f'</g>'
    )


def _sun(p: dict) -> str:
    """Солнце и вращающиеся лучи: утро и энергия дня."""
    c = p["a"]
    rays = "".join(
        f'<path d="M60 60 {x} {y}" stroke="{c}" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/>'
        for x, y in ((60, 8), (60, 112), (8, 60), (112, 60), (23, 23), (97, 97), (23, 97), (97, 23))
    )
    return (
        f'<g transform="translate(60,60)"><g>{rays}{spin(40)}</g></g>'
        f'<circle cx="60" cy="60" r="28" fill="{c}" fill-opacity=".16" stroke="{c}" stroke-opacity=".9" stroke-width="2"/>'
        f'<circle cx="60" cy="60" r="18" fill="{c}" fill-opacity=".75">{pulse(4, .7)}</circle>'
    )


def _body(p: dict) -> str:
    """Силуэт человека и пульс-линия здоровья поверх (осанка, тело)."""
    c = p["a"]
    # Руки и ноги рисуем линиями с бедра, а не от центра корпуса:
    # иначе в маленьком размере силуэт превращается в «палочного человечка».
    return (
        f'<circle cx="60" cy="30" r="13" fill="{c}" fill-opacity=".5" stroke="{c}" stroke-opacity=".95" stroke-width="2.4"/>'
        f'<path d="M60 45C56 45 53 48 53 52V74C53 78 56 80 60 80C64 80 67 78 67 74V52C67 48 64 45 60 45Z" fill="{c}" fill-opacity=".38" stroke="{c}" stroke-opacity=".9" stroke-width="1.8"/>'
        f'<path d="M53 54 36 68M67 54 84 68" stroke="{c}" stroke-width="5" stroke-linecap="round"/>'
        f'<path d="M57 79 48 104M63 79 72 104" stroke="{c}" stroke-width="5.4" stroke-linecap="round"/>'
        f'<path d="M14 62H32L40 50 49 76 57 62H106" fill="none" stroke="{c}" stroke-opacity=".9" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="170" stroke-dashoffset="170">{dash_line(170, 4, 1)}</path>'
        f'<circle cx="36" cy="68" r="2.6" fill="{c}">{pulse(4, .2)}</circle>'
        f'<circle cx="84" cy="68" r="2.6" fill="{c}">{pulse(4, 1, .2)}</circle>'
    )


def _heart(p: dict) -> str:
    """Сердце с кардиограммой внутри: удары и пульс."""
    c = p["a"]
    return (
        f'<path d="M60 100C36 82 22 68 26 50 29 36 46 32 56 44 60 34 72 28 84 34 98 41 102 60 60 100Z" fill="{c}" fill-opacity=".22" stroke="{c}" stroke-opacity=".95" stroke-width="2.2" stroke-linejoin="round">'
        f'<animate attributeName="fill-opacity" values=".12;.34;.12" dur="4s" repeatCount="indefinite"/></path>'
        f'<path d="M34 66H48L53 54 60 78 67 62 72 66H92" fill="none" stroke="{c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="120" stroke-dashoffset="120">{dash_line(120, 3.6, 1)}</path>'
        f'<g stroke="{c}" stroke-opacity=".45" stroke-width="1.6" stroke-linecap="round"><path d="M60 6V16M40 10 44 19M80 10 76 19">{pulse(4, .2, .9)}</path></g>'
    )


def _key(p: dict) -> str:
    """Старинный ключ и орбита: доступ и найденное решение."""
    c = p["a"]
    return (
        f'<g transform="rotate(-28 60 60)">'
        f'<circle cx="34" cy="60" r="17" fill="none" stroke="{c}" stroke-opacity=".95" stroke-width="3"/>'
        f'<circle cx="34" cy="60" r="6" fill="{c}" fill-opacity=".45"/>'
        f'<path d="M51 60H98" stroke="{c}" stroke-width="3" stroke-linecap="round"/>'
        f'<path d="M80 60V72M90 60V70" stroke="{c}" stroke-width="3" stroke-linecap="round"/>'
        f'</g>'
        f'<circle cx="60" cy="60" r="44" fill="none" stroke="{c}" stroke-opacity=".18" stroke-dasharray="4 7">'
        f'<animate attributeName="stroke-opacity" values=".1;.35;.1" dur="4.4s" repeatCount="indefinite"/>{spin(26)}</circle>'
        f'<circle cx="98" cy="22" r="2.5" fill="{c}">{pulse(4, .2)}</circle>'
    )


def _ladder(p: dict) -> str:
    """Лестница вверх: ступени, искра роста поднимается по ней."""
    c = p["a"]
    rungs = "".join(
        f'<path d="M28 {y}H92" stroke="{c}" stroke-opacity=".5" stroke-width="1.6"/>' for y in (98, 84, 70, 56, 42)
    )
    return (
        f'<path d="M28 100V14M92 100V14" stroke="{c}" stroke-opacity=".85" stroke-width="2.6" stroke-linecap="round"/>'
        + rungs
        + f'<circle cx="60" cy="88" r="3.5" fill="{c}">'
          f'<animate attributeName="cy" values="92;24" dur="4.4s" repeatCount="indefinite"/>'
          f'<animate attributeName="cx" values="40;80" dur="4.4s" repeatCount="indefinite"/>'
          f'<animate attributeName="opacity" values="1;1;0" keyTimes="0;.85;1" dur="4.4s" repeatCount="indefinite"/>'
          f'</circle>'
        + f'<circle cx="60" cy="10" r="2" fill="{c}" fill-opacity=".6">{pulse(4.4, .2, .9)}</circle>'
    )


def _wallet(p: dict) -> str:
    """Кошелёк и падающая монета: деньги под контролем."""
    c = p["a"]
    return (
        f'<path d="M18 34H92C98 34 102 38 102 44V84C102 90 98 94 92 94H18C12 94 8 90 8 84V44C8 38 12 34 18 34Z" fill="{c}" fill-opacity=".16" stroke="{c}" stroke-opacity=".9" stroke-width="2"/>'
        f'<path d="M8 50H102" stroke="{c}" stroke-opacity=".5" stroke-width="1.6"/>'
        f'<rect x="66" y="62" width="38" height="20" rx="8" fill="{c}" fill-opacity=".35" stroke="{c}" stroke-opacity=".9"/>'
        f'<g><circle cx="60" cy="24" r="12" fill="{c}" fill-opacity=".6" stroke="{c}" stroke-opacity=".95" stroke-width="2"/>'
        f'<path d="M60 17V31" stroke="{c}" stroke-width="2.2" stroke-linecap="round"/>'
        f'<animate attributeName="opacity" values=".2;1;1" keyTimes="0;.4;1" dur="4s" repeatCount="indefinite"/></g>'
        f'<circle cx="34" cy="22" r="2" fill="{c}">{pulse(4, .15, .9)}</circle>'
        f'<circle cx="84" cy="18" r="2.4" fill="{c}">{pulse(4, .9, .15)}</circle>'
    )


def _chart(p: dict) -> str:
    """Столбики роста и линия тренда: капитал и прогресс."""
    c = p["a"]
    bars = "".join(
        f'<rect x="{x}" y="{y}" width="14" height="{100 - y}" rx="2" fill="{c}" fill-opacity="{op}" stroke="{c}" stroke-opacity=".7"/>'
        for x, y, op in ((26, 78, ".16"), (48, 62, ".26"), (70, 46, ".38"), (92, 30, ".52"))
    )
    return (
        f'<path d="M16 16V100H110" stroke="{c}" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>'
        + bars
        + f'<path d="M26 74 48 58 70 42 98 24" fill="none" stroke="{c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="100" stroke-dashoffset="100" opacity=".9">{dash_line(100, 4, .6)}</path>'
        + f'<circle cx="98" cy="24" r="3.4" fill="{c}">{pulse(4, .4)}</circle>'
    )


def _chat(p: dict) -> str:
    """Переписка: каретка печатает, точка сообщения улетает."""
    c = p["a"]
    return (
        f'<rect x="14" y="22" width="92" height="60" rx="10" fill="{c}" fill-opacity=".14" stroke="{c}" stroke-opacity=".9" stroke-width="2"/>'
        f'<path d="M32 82 30 96 46 82Z" fill="{c}" fill-opacity=".3" stroke="{c}" stroke-opacity=".9"/>'
        f'<g stroke="{c}" stroke-opacity=".65" stroke-width="2.4" stroke-linecap="round"><path d="M26 40H74M26 52H60M26 64H68"/></g>'
        f'<rect x="72" y="58" width="2.6" height="12" fill="{c}"><animate attributeName="opacity" values="1;0;1" dur="1.1s" repeatCount="indefinite"/></rect>'
        f'<circle cx="88" cy="88" r="3" fill="{c}">'
        f'<animate attributeName="cy" values="88;20" dur="4.4s" repeatCount="indefinite"/>'
        f'<animate attributeName="opacity" values="1;0" dur="4.4s" repeatCount="indefinite"/></circle>'
    )


def _users(p: dict) -> str:
    """Группа людей и связи между ними (нетворкинг)."""
    c = p["a"]
    fig = f'fill="{c}" fill-opacity=".4" stroke="{c}" stroke-opacity=".9" stroke-width="2"'
    return (
        f'<g stroke="{c}" stroke-opacity=".4" stroke-width="1.4"><path d="M60 34 26 76M60 34 94 76M26 76H94"/>'
        f'<animate attributeName="stroke-opacity" values=".12;.55;.12" dur="4.4s" repeatCount="indefinite"/></g>'
        f'<circle cx="60" cy="26" r="11" {fig}/>'
        f'<path d="M46 74C46 58 74 58 74 74Z" {fig}/>'
        f'<circle cx="26" cy="70" r="9" {fig}/><path d="M14 104C14 90 38 90 38 104Z" {fig}/>'
        f'<circle cx="94" cy="70" r="9" {fig}/><path d="M82 104C82 90 106 90 106 104Z" {fig}/>'
        f'<circle cx="60" cy="34" r="2.6" fill="{c}">{pulse(4, .3)}</circle>'
    )


def _handshake(p: dict) -> str:
    """Рукопожатие: две руки и точка договорённости."""
    c = p["a"]
    return (
        f'<path d="M10 84 44 62 60 74 76 62 110 84" fill="none" stroke="{c}" stroke-opacity=".9" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
        f'<path d="M10 62 44 76 60 74 76 76 110 62" fill="none" stroke="{c}" stroke-opacity=".45" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
        f'<circle cx="60" cy="74" r="12" fill="{c}" fill-opacity=".25" stroke="{c}" stroke-opacity=".9"/>'
        f'<circle cx="60" cy="74" r="5" fill="{c}">{pulse(4, .4)}</circle>'
        f'<g stroke="{c}" stroke-opacity=".6" stroke-width="1.8" stroke-linecap="round"><path d="M60 40V50M44 46 49 54M76 46 71 54"/>{pulse(4, .2)}</g>'
    )


def _lamp(p: dict) -> str:
    """Лампа с конусом света: идея и публичное выступление."""
    c = p["a"]
    return (
        f'<path d="M18 52H102L118 104H2Z" fill="{c}" fill-opacity=".09">{pulse(4, .4)}</path>'
        f'<path d="M34 20H86L102 52H18Z" fill="{c}" fill-opacity=".28" stroke="{c}" stroke-opacity=".9" stroke-width="2" stroke-linejoin="round"/>'
        f'<path d="M24 52H96" stroke="{c}" stroke-opacity=".8" stroke-width="2.2"/>'
        f'<circle cx="60" cy="52" r="8" fill="{c}" fill-opacity=".85">{pulse(4, .55)}</circle>'
        f'<g stroke="{c}" stroke-opacity=".55" stroke-width="1.8" stroke-linecap="round"><path d="M60 4V14M30 10 34 18M90 10 86 18"/></g>'
    )


def _wave(p: dict) -> str:
    """Три волны в противофазе: движение, мобильность, свобода."""
    c = p["a"]
    return "".join(
        f'<path d="M4 {y}C16 {y - a} 26 {y + a} 38 {y}C50 {y - a} 60 {y + a} 72 {y}C84 {y - a} 94 {y + a} 116 {y}" '
        f'fill="none" stroke="{c}" stroke-opacity="{op}" stroke-width="{w}" stroke-linecap="round">'
        f'<animateTransform attributeName="transform" type="translate" values="0 0;-24 0;0 0" dur="{d}s" repeatCount="indefinite"/>'
        f'</path>'
        for y, a, op, w, d in ((40, 14, ".85", 2.6, 4), (60, 18, ".6", 2.2, 5), (80, 12, ".4", 2, 6))
    )


def _seed(p: dict) -> str:
    """Росток с листьями: привычка и питание растут постепенно."""
    c = p["a"]
    return (
        f'<path d="M16 96H104" stroke="{c}" stroke-opacity=".55" stroke-width="2.2" stroke-linecap="round"/>'
        f'<path d="M60 96C60 74 60 58 60 44" stroke="{c}" stroke-width="2.6" stroke-linecap="round" fill="none"/>'
        f'<path d="M60 70C42 70 32 58 32 44 50 44 60 56 60 70Z" fill="{c}" fill-opacity=".28" stroke="{c}" stroke-opacity=".9"/>'
        f'<path d="M60 58C78 58 88 46 88 32 70 32 60 44 60 58Z" fill="{c}" fill-opacity=".4" stroke="{c}" stroke-opacity=".9"/>'
        f'<circle cx="60" cy="40" r="4" fill="{c}">{pulse(4.2, .5)}</circle>'
        f'<g fill="{c}"><circle cx="34" cy="22" r="2">{pulse(4, .1, .85)}</circle><circle cx="84" cy="18" r="2.4">{pulse(4, .85, .1)}</circle></g>'
    )


def _star(p: dict) -> str:
    """Звезда с блеском: личный бренд и узнаваемость."""
    c = p["a"]
    return (
        f'<circle cx="60" cy="60" r="46" fill="none" stroke="{c}" stroke-opacity=".16" stroke-dasharray="3 8"/>'
        f'<path d="M60 12 72 44 106 46 80 68 88 102 60 84 32 102 40 68 14 46 48 44Z" fill="{c}" fill-opacity=".3" stroke="{c}" stroke-opacity=".95" stroke-width="2.2" stroke-linejoin="round">{pulse(4, .6)}</path>'
        f'<g fill="{c}"><path d="M96 20 98 25 103 27 98 29 96 34 94 29 89 27 94 25Z">{pulse(3.8, .2)}</path>'
        f'<path d="M20 30 21.6 34 25.6 35.6 21.6 37.2 20 41.2 18.4 37.2 14.4 35.6 18.4 34Z">{pulse(3.8, 1, .2)}</path></g>'
    )


def _check(p: dict) -> str:
    """Галочка и печать успеха: завершение курса и итоги."""
    c = p["a"]
    return (
        f'<circle cx="60" cy="60" r="42" fill="{c}" fill-opacity=".08" stroke="{c}" stroke-opacity=".4" stroke-dasharray="4 7">{spin(30)}</circle>'
        f'<circle cx="60" cy="60" r="32" fill="{c}" fill-opacity=".16" stroke="{c}" stroke-opacity=".9" stroke-width="2"/>'
        f'<path d="M42 60 54 72 80 46" fill="none" stroke="{c}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="70" stroke-dashoffset="70">{dash_line(70, 4, .5)}</path>'
        f'<circle cx="60" cy="60" r="10" fill="none" stroke="{c}" stroke-opacity=".6">{pulse(4, .6, 0)}</circle>'
    )


def _map(p: dict) -> str:
    """Карта с маршрутом: система знаний и второй мозг."""
    c = p["a"]
    return (
        f'<path d="M12 32 40 20 76 32 108 20V92L76 104 40 92 12 104Z" fill="{c}" fill-opacity=".1" stroke="{c}" stroke-opacity=".7"/>'
        f'<path d="M40 20V92M76 32V104" stroke="{c}" stroke-opacity=".35"/>'
        f'<path d="M24 84 44 62 64 72 88 40" fill="none" stroke="{c}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="110" stroke-dashoffset="110">{dash_line(110, 4.4, .65)}</path>'
        f'<g fill="{c}"><circle cx="24" cy="84" r="3.2"/><circle cx="44" cy="62" r="3.2"/><circle cx="64" cy="72" r="3.2"/>'
        f'<circle cx="88" cy="40" r="4.4">{pulse(4, .45)}</circle></g>'
    )


def _mind(p: dict) -> str:
    """Разум: ядро внимания, орбиты и искры (нейронная сеть)."""
    c = p["a"]
    nodes = f'<g fill="{c}"><circle cx="22" cy="42" r="3"/><circle cx="98" cy="38" r="3"/><circle cx="30" cy="92" r="3"/>' \
            f'<circle cx="92" cy="90" r="3"/><circle cx="60" cy="14" r="3"/><circle cx="60" cy="106" r="3"/></g>'
    return (
        f'<g stroke="{c}" stroke-opacity=".4" stroke-width="1.4">'
        f'<path d="M60 60 22 42M60 60 98 38M60 60 30 92M60 60 92 90M60 60 60 14M60 60 60 106"/>'
        f'<animate attributeName="stroke-opacity" values=".15;.6;.15" dur="4.4s" repeatCount="indefinite"/></g>'
        + nodes
        + f'<circle cx="60" cy="60" r="26" fill="none" stroke="{c}" stroke-opacity=".25" stroke-dasharray="3 6">{spin(24)}</circle>'
        f'<circle cx="60" cy="60" r="18" fill="{c}" fill-opacity=".2" stroke="{c}" stroke-opacity=".9"/>'
        f'<circle cx="60" cy="60" r="8" fill="{c}" fill-opacity=".75">{pulse(4, .5)}</circle>'
    )


# Ключ ART_ICONS -> сцена. Ключи обязаны совпасть с ART_ICONS (см. check_coverage).
SCENES = {
    "book": _book,
    "speech": _speech,
    "mind": _mind,
    "breath": _breath,
    "shield": _shield,
    "moon": _moon,
    "sun": _sun,
    "body": _body,
    "heart": _heart,
    "target": _target,
    "clock": _clock,
    "bolt": _bolt,
    "check": _check,
    "puzzle": _puzzle,
    "key": _portico,      # дворец памяти: античный портик с колоннами
    "eye": _eye,
    "ladder": _ladder,
    "wallet": _wallet,
    "chart": _chart,
    "chat": _chat,
    "users": _users,
    "handshake": _handshake,
    "lamp": _lamp,
    "wave": _wave,
    "seed": _seed,
    "compass": _compass,
    "star": _star,
    "scale": _scale,
    "map": _map,
}

# Что каждая сцена показывает — для отчёта и, главное, для быстрой ловли
# опечаток: две разные темы не должны рисовать один и тот же рисунок.
MOTIFS = {
    "book": "стопка книг и раскрытая страница",
    "speech": "два облака диалога с ответом",
    "mind": "ядро внимания с орбитами и нейронами",
    "breath": "концентрические волны дыхания",
    "shield": "щит с галочкой защиты",
    "moon": "полумесяц и мерцающие звёзды",
    "sun": "солнце с вращающимися лучами",
    "body": "силуэт и пульс-линия",
    "heart": "сердце с кардиограммой",
    "target": "мишень с траекторией попадания",
    "clock": "циферблат с идущей стрелкой",
    "bolt": "молния энергии",
    "check": "печать успеха с галочкой",
    "puzzle": "мозаика с подсвеченным элементом",
    "key": "античный портик (дворец памяти)",
    "eye": "схема глаза с лучами зрения",
    "ladder": "лестница роста с бегущей искрой",
    "wallet": "кошелёк с монетой",
    "chart": "столбики и линия тренда",
    "chat": "письмо с печатающей кареткой",
    "users": "связи между людьми",
    "handshake": "рукопожатие и точка договорённости",
    "lamp": "лампа с конусом света",
    "wave": "три волны в противофазе",
    "seed": "росток с листьями",
    "compass": "компас с розой ветров",
    "star": "звезда с блеском",
    "scale": "весы с качающимися чашами",
    "map": "карта с маршрутом",
}


# ---------------------------------------------------------------------------
# Композиция картинки
# ---------------------------------------------------------------------------
def esc(s: str) -> str:
    """Экранирование текста перед вставкой в SVG."""
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


# Общий декор кадра: «облако света» за объектом, орбита и искры. Вставляется
# перед сценой, поэтому называется сценарием: сцена — это объект, сценарий —
# свет вокруг него.
def scenario(kind: str) -> str:
    light = _glowfield() + "\n" + _orbit()
    spark = _twinkle(106, 30, 4.5) + "\n" + _twinkle(14, 92, 4, 1.5) + "\n" + _twinkle(94, 108, 3.5, 2.5)
    if kind in ("eye", "target", "mind", "compass", "clock", "map"):
        return light + "\n" + spark
    if kind in ("moon", "star", "sun"):
        return light + "\n" + spark + "\n" + _twinkle(22, 20, 3.5, .8)
    return light + "\n" + spark


def scene_svg(key: str, accent: str) -> str:
    """Сцена в квадрате 120x120 (внутренняя часть отдельного <svg>).

    Назначение: просмотр кадра из генератора. В рантайме картинку собирает
    genArtUri из той же таблицы, добавляя фон и текстовую часть.
    """
    p = pal(accent)
    fn = SCENES.get(key) or SCENES["target"]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">'
            f'{scenario(key)}{fn(p)}</svg>')


def strip_animation(markup: str) -> str:
    """Та же сцена без SMIL (для prefers-reduced-motion).

    Вырезаются теги оживления вместе с содержимым. Фигуры остаются в
    исходном — видимом — состоянии: смысл сцены не теряется.
    """
    return re.sub(r"<animate(?:Transform|Motion)?\b[^>]*?(?:/>|>.*?</animate(?:Transform|Motion)?>)",
                  "", markup, flags=re.S)


def encode_uri(markup: str) -> str:
    """data-URI как в приложении: encodeURIComponent по всему документу."""
    safe = "".join(
        ch if (ch.isalnum() or ch in "-_.!~*'()") else
        "".join(f"%{b:02X}" for b in ch.encode("utf-8"))
        for ch in markup
    )
    return "data:image/svg+xml;charset=utf-8," + safe


# ---------------------------------------------------------------------------
# JS-блок (вставляется между маркерами)
# ---------------------------------------------------------------------------
JS_TEMPLATE = r"""
        /* =====================================================================
           АРТ-ДВИЖОК КУРСОВ.
           Файл сгенерирован: life-os-backend/gen_course_art.py — правь .py
           и запускай `python gen_course_art.py --apply`, а не этот блок.
           Слои:
             1) GEN_SCENES — сцена на каждый ключ ART_ICONS в двух вариантах:
                [0] с SMIL-анимацией, [1] статичная (prefers-reduced-motion);
             2) genArtUri  — сборка data:URI (CSP разрешает только data:,
                поэтому картинок с сервера нет);
             3) courseArt2 / lessonArt2 — готовые обложки 720x220 и 720x200.
           Старые courseArt/lessonArt оставлены как fallback и не меняются:
           courseArt2 только переопределяет courseArt той же сигнатурой.
           ===================================================================== */
        const GEN_KEYS = [__KEYS__];

        /* ---- СЛОЙ 1: сцены (сгенерировано) ---- */
        const GEN_SCENES = {
__SCENES__
        };

        /* Светлые/тёмные значения акцента: в SVG-атрибут нельзя пускать
           произвольную строку — скобка или кавычка сломают разметку картинки,
           поэтому всё, что не похоже на hex, заменяется янтарём проекта. */
        function genAccent(v) {
            const s = String(v == null ? "" : v).trim();
            return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : "#e2be7d";
        }

        /* Показывать ли анимацию. Пользовательскую настройку
           «уменьшить движение» уважаем: отдаём статичную сцену.
           matchMedia спрашиваем один раз и запоминаем результат. */
        let GEN_STILL = null;
        function genStill() {
            if (GEN_STILL !== null) return GEN_STILL;
            try {
                GEN_STILL = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
            } catch (e) {
                GEN_STILL = false;
            }
            return GEN_STILL;
        }

        /* Готовый документ картинки: фон-плита + сетка + сцена.
           Недорогой HUD-контекст — без него сцена «висит в пустоте». */
        function genArtDoc(scene, accent, w, h) {
            const id = "g" + w + "x" + h + accent.slice(1);
            let grid = "";
            for (let x = 20; x < w; x += 20) grid += "M" + x + " 0V" + h;
            for (let y = 20; y < h; y += 20) grid += "M0 " + y + "H" + w;
            return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '">'
                + '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1">'
                + '<stop offset="0" stop-color="#15151b"/><stop offset=".55" stop-color="#0b0b0e"/>'
                + '<stop offset="1" stop-color="__BGDEEP__"/></linearGradient>'
                + '<radialGradient id="' + id + 'g" cx="50%" cy="50%" r="50%">'
                + '<stop offset="0" stop-color="' + accent + '" stop-opacity=".33"/>'
                + '<stop offset="1" stop-color="' + accent + '" stop-opacity="0"/></radialGradient></defs>'
                + '<rect width="' + w + '" height="' + h + '" fill="url(#' + id + ')"/>'
                + '<g stroke="' + accent + '" stroke-opacity=".07"><path d="' + grid + '"/></g>'
                + '<circle cx="' + w * 0.16 + '" cy="' + h * 0.5 + '" r="' + h * 0.62 + '" fill="url(#' + id + 'g)"/>'
                + scene
                + '<rect x=".5" y=".5" width="' + (w - 1) + '" height="' + (h - 1) + '" fill="none" stroke="' + accent + '" stroke-opacity=".22"/>'
                + '</svg>';
        }

        /* Сцена ключа в нужный размер. Декор (свет, орбита, искры) — часть
           слоя сцены, поэтому здесь добавляется только масштаб.
           Неизвестный ключ -> мишень, как и в старом courseArt:
           пустой картинки быть не должно. */
        function genScene(kind, accent, size, still) {
            const set = GEN_SCENES[kind] || GEN_SCENES.target;
            return '<svg viewBox="0 0 120 120" x="0" y="0" width="' + size + '" height="' + size + '">'
                + set[still ? 1 : 0].replace(/\{A\}/g, accent) + "</svg>";
        }

        /* Сборка data:URI. Результат кэшируется: на экране десятки обложек,
           повторно кодировать одну и ту же картинку незачем. */
        const GEN_CACHE = Object.create(null);
        function genArtUri(kind, accent, w, h, deco, still) {
            const ck = kind + "|" + accent + "|" + w + "x" + h + "|" + (deco ? 1 : 0) + "|" + (still ? 1 : 0);
            if (GEN_CACHE[ck]) return GEN_CACHE[ck];
            const sceneBox = deco ? '<g transform="translate(24,24)">' + genScene(kind, accent, 120, still) + "</g>"
                                  : genScene(kind, accent, 120, still);
            let uri = svgUri(genArtDoc(sceneBox, accent, w, h));
            // Страховка от раздувания: слишком длинный URI заменяется
            // статичной версией, и лишь если не помогло — простой рамкой.
            if (uri.length > __MAXURI__) uri = svgUri(genArtDoc(genScene(kind, accent, 120, true), accent, w, h));
            if (uri.length > __MAXURI__) uri = svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h + '"><rect width="' + w + '" height="' + h + '" fill="__BGDEEP__"/></svg>');
            GEN_CACHE[ck] = uri;
            return uri;
        }

        /* Текст ВНУТРИ SVG. escHtml здесь нельзя: он превращает кавычки в
           &quot; и экранирует обратную кавычку, ломая шаблонные строки.
           Перевод строки в <text> тоже недопустим — заменяем пробелом. */
        function genTxt(s) {
            return String(s == null ? "" : s)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/["\r\n\t]/g, " ");
        }

        /* Длина подчёркивания по числу символов: измерять текст в SVG,
           который ещё не нарисован, нельзя, а шрифты у систем разные. */
        function genUnder(len, min, max, size) {
            return Math.max(min, Math.min(max, String(len).length * size));
        }

        /* ---- СЛОЙ 3: обложка курса 720x220 ---- */
        function courseArt2(kind, line1, line2, accent) {
            const acc = genAccent(accent);
            const still = genStill();
            const w = 720, h = 220, left = 236;
            const ulen = genUnder(line1, 64, 430, 18);
            const under = still
                ? '<path d="M' + left + " " + (h - 48) + "H" + (left + ulen) + '"/>'
                : '<path d="M' + left + " " + (h - 48) + "H" + (left + ulen) + '" stroke-dasharray="' + ulen + '" stroke-dashoffset="' + ulen + '">'
                  + '<animate attributeName="stroke-dashoffset" values="' + ulen + ';0;0" keyTimes="0;.55;1" dur="4s" repeatCount="indefinite"/></path>';
            const svg = genArtDoc(
                '<g transform="translate(24,50)">' + genScene(kind, acc, 124, still) + "</g>"
                + '<g fill="none" stroke="' + acc + '" stroke-opacity=".45" stroke-width="1.5">'
                + '<path d="M8 8H22M8 8V22"/><path d="M' + (w - 8) + ' 8H' + (w - 22) + 'M' + (w - 8) + ' 8V22"/>'
                + "</g>"
                + '<text x="' + left + '" y="98" font-family="Rajdhani, sans-serif" font-size="44" font-weight="700" fill="__HI__" letter-spacing="1.5">' + genTxt(line1) + "</text>"
                + '<text x="' + left + '" y="130" font-family="JetBrains Mono, monospace" font-size="14" fill="__MID__" letter-spacing="1">' + genTxt(line2) + "</text>"
                + '<g stroke="' + acc + '" stroke-width="2.5" stroke-linecap="round">' + under + "</g>"
                + '<text x="' + (w - 20) + '" y="36" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10" fill="__LO__" letter-spacing="1.5">AXIOM // LIFE_OS</text>',
                acc, w, h);
            return svgUri(svg);
        }

        /* ---- СЛОЙ 3: картинка урока 720x200 ---- */
        function lessonArt2(kind, line1, line2, accent) {
            const acc = genAccent(accent);
            const still = genStill();
            const w = 720, h = 200, left = 212;
            const ulen = genUnder(line1, 56, 400, 15);
            const under = still
                ? '<path d="M' + left + " " + (h - 38) + "H" + (left + ulen) + '"/>'
                : '<path d="M' + left + " " + (h - 38) + "H" + (left + ulen) + '" stroke-dasharray="' + ulen + '" stroke-dashoffset="' + ulen + '">'
                  + '<animate attributeName="stroke-dashoffset" values="' + ulen + ';0;0" keyTimes="0;.6;1" dur="4.2s" repeatCount="indefinite"/></path>';
            const svg = genArtDoc(
                '<g transform="translate(20,34)">' + genScene(kind, acc, 132, still) + "</g>"
                + '<text x="' + left + '" y="88" font-family="Rajdhani, sans-serif" font-size="38" font-weight="700" fill="__HI__" letter-spacing="1.5">' + genTxt(line1) + "</text>"
                + '<text x="' + left + '" y="116" font-family="JetBrains Mono, monospace" font-size="12.5" fill="__MID__" letter-spacing=".8">' + genTxt(line2) + "</text>"
                + '<g stroke="' + acc + '" stroke-width="2.2" stroke-linecap="round">' + under + "</g>"
                + '<text x="' + (w - 18) + '" y="32" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10" fill="__LO__" letter-spacing="1.5">AXIOM // УРОК</text>',
                acc, w, h);
            return svgUri(svg);
        }

        /* Переключение на новый движок БЕЗ правки const COURSES: курсы вызывают
           courseArt(...), а обёртка отдаёт courseArt2(...). Сам движок
           вызывается напрямую (GEN_CORE), поэтому рекурсии нет, а старые
           courseArt/lessonArt остаются нетронутыми как fallback. */
        const GEN_CORE = { courseArt: courseArt2, lessonArt: lessonArt2 };
        courseArt = function (kind, line1, line2, accent) {
            try {
                return GEN_CORE.courseArt(kind, line1, line2, accent);
            } catch (e) {
                return GEN_SCENES.fallback;
            }
        };
        lessonArt = function (kind, line1, line2, accent) {
            try {
                return GEN_CORE.lessonArt(kind, line1, line2, accent);
            } catch (e) {
                return GEN_SCENES.fallback;
            }
        };
"""


def build_js(keys: list[str], scenes: dict[str, tuple[str, str]]) -> str:
    """Собирает JS-блок для вставки между маркерами."""
    lines = []
    for key in sorted(keys):
        normal, still = scenes[key]
        # Шаблонные строки с backtick-разделителями уже применяются в Python:
        # \{A\} заменяется на месте (сцены уже нарисованы под конкретный цвет).
        lines.append(f'            {key}: [`{normal}`, `{still}`],')
    js = (JS_TEMPLATE
          .replace("__KEYS__", ", ".join(f'"{k}"' for k in sorted(keys)))
          .replace("__SCENES__", "\n".join(lines))
          .replace("__MAXURI__", str(MAX_URI))
          .replace("__BGDEEP__", BG_DEEP)
          .replace("__HI__", TEXT_HI)
          .replace("__MID__", TEXT_MID)
          .replace("__LO__", TEXT_LO))
    return js


# ---------------------------------------------------------------------------
# index.html: чтение, поиск маркеров, запись
# ---------------------------------------------------------------------------
def read_html() -> str:
    return HTML.read_text(encoding="utf-8")


def icon_keys(html: str) -> list[str]:
    """Ключи const ART_ICONS — источник правды о наборе картинок."""
    m = re.search(r"const ART_ICONS = \{([\s\S]*?)\n        \};", html)
    if not m:
        raise SystemExit("FAIL: в index.html не найден const ART_ICONS")
    return re.findall(r"(?m)^\s{4,}([a-z_][a-z0-9_]*):\s*`", m.group(1))


def mark_span(html: str) -> tuple[int, int] | None:
    """Границы [конец START, начало END) или None, если маркеров нет."""
    i = html.find(START_MARK)
    j = html.find(END_MARK)
    if i < 0 or j < 0 or j < i:
        return None
    return i + len(START_MARK), j


def current_block(html: str) -> str:
    span = mark_span(html)
    return "" if span is None else html[span[0]:span[1]]


def apply_block(html: str, block: str) -> str:
    """Кладёт block между маркерами (создаёт маркеры, если их нет)."""
    span = mark_span(html)
    if span is not None:
        return html[:span[0]] + "\n" + block + "\n" + INDENT + html[span[1]:]
    # Маркеров нет — создаём их перед функцией courseArt.
    if ANCHOR not in html:
        raise SystemExit(f"FAIL: не найдено ни маркеров, ни опорной строки «{ANCHOR}»")
    pos = html.index(ANCHOR)
    line_start = html.rfind("\n", 0, pos) + 1
    insert = (START_MARK + "\n" + block + "\n" + INDENT + END_MARK + "\n\n" + INDENT)
    return html[:line_start] + insert + html[line_start:]


def revert(html: str) -> str:
    """Возвращает два маркера подряд — состояние до генерации."""
    return apply_block(html, "")


# ---------------------------------------------------------------------------
# Проверки
# ---------------------------------------------------------------------------
def data_uris_in(block: str) -> list[str]:
    return re.findall(r"data:image/svg\+xml[^`\"]*", block)


def check_coverage(keys: list[str]) -> list[str]:
    """Каждый ключ ART_ICONS должен иметь сцену."""
    missing = [k for k in keys if k not in SCENES]
    extra = [k for k in SCENES if k not in keys]
    problems = []
    if missing:
        problems.append(f"нет сцены для ключей ART_ICONS: {', '.join(missing)}")
    if extra:
        # не ошибка, но мусор в генераторе нужно чистить
        print(f"ВНИМАНИЕ: сцены без ключа ART_ICONS: {', '.join(extra)}")
    return problems


def check_uri_sizes(keys: list[str], accent: str = BASE_ACC) -> list[str]:
    """Индивидуальные URI сцен + итоговые обложки против лимита."""
    problems = []
    for key in keys:
        uri = encode_uri(scene_svg(key, accent))
        if len(uri) > MAX_URI:
            problems.append(f"{key}: URI сцены {len(uri)} > {MAX_URI}")
    return problems


def block_size(block: str) -> int:
    """Размер блока в байтах UTF-8 (именно он прибавится к index.html)."""
    return len(block.encode("utf-8"))


# ---------------------------------------------------------------------------
# Живая проверка: собрать блок в Node и реально отрисовать обложки.
# Статическая проверка текста не ловит, например, опечатку в имени функции
# внутри шаблонной строки — картинка «нарисуется» пустой. Поэтому блок
# исполняется в изолированном окружении с заглушками app-API.
# ---------------------------------------------------------------------------
NODE_CANDIDATES = [
    Path(r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"),
]

NODE_HARNESS = r"""
const fs = require('fs');
const block = fs.readFileSync(process.argv[2], 'utf8');
const keys = JSON.parse(process.argv[3]);

// Заглушки app-API: ровно то, чем пользуется блок.
function svgUri(m){ return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(m); }
globalThis.svgUri = svgUri;
globalThis.window = { matchMedia: () => ({ matches: process.env.STILL === '1' }) };
let courseArt = function () { return "fallback"; };
let lessonArt = function () { return "fallback"; };
const wrap = new Function(
  'svgUri', 'window',
  'let courseArt = function(){ return "fallback"; };\n' +
  'let lessonArt = function(){ return "fallback"; };\n' +
  block + '\n' +
  'return { courseArt: courseArt, lessonArt: lessonArt, courseArt2: GEN_CORE.courseArt, ' +
  'lessonArt2: GEN_CORE.lessonArt, keys: GEN_KEYS, scenes: GEN_SCENES };'
);
const app = wrap(svgUri, globalThis.window);

let problems = [];
const MAX = Number(process.argv[4]) || 14000;

// 1) все ключи ART_ICONS покрыты
for (const k of keys) if (!app.scenes[k]) problems.push('нет сцены: ' + k);
if (app.keys.length !== keys.length) problems.push('GEN_KEYS.length=' + app.keys.length + ' != ' + keys.length);

// 2) вызовы через обёртку идут в новый движок
if (app.courseArt('book', 'ТЕСТ', 'ПОДПИСЬ', '#7fb6e2') === 'fallback') problems.push('courseArt не переключён на новый движок');
if (app.lessonArt('book', 'ТЕСТ', 'ПОДПИСЬ', '#7fb6e2') === 'fallback') problems.push('lessonArt не переключён на новый движок');

// 3) обложки: длина URI, валидная SVG, все ключи, мусорные акценты
let maxU = 0, maxK = '';
const accents = ['#7fb6e2', '#8fd6b4', '#e2be7d', '#b39ddb', null, '"><script>alert(1)</script>', 'red;fill:url(#x)'];
for (const k of keys) {
  for (const acc of accents) {
    for (const [name, fn] of [['courseArt2', app.courseArt2], ['lessonArt2', app.lessonArt2]]) {
      const u = fn(k, 'ЗАГОЛОВОК', 'подпись', acc);
      if (!u.startsWith('data:image/svg+xml')) { problems.push(name + ' не data:URI: ' + k); break; }
      if (u.length > maxU) { maxU = u.length; maxK = k + '/' + name; }
      if (u.length > MAX) problems.push(name + ' ' + k + ': ' + u.length + ' > ' + MAX);
      const doc = decodeURIComponent(u.slice(u.indexOf(',') + 1));
      if (!doc.startsWith('<svg') || !doc.endsWith('</svg>')) problems.push(name + ' ' + k + ': битая SVG');
      if (doc.includes('<script') || doc.includes('<img')) problems.push(name + ' ' + k + ': опасный тег');
      if (/https?:\/\//.test(doc.split('http://www.w3.org/2000/svg').join(''))) problems.push(name + ' ' + k + ': внешняя ссылка');
      if (acc === '"><script>alert(1)</script>' && doc.includes('script>')) problems.push(name + ' ' + k + ': XSS в акценте');
    }
  }
}

// 4) текст пользователя экранируется
const inj = app.courseArt2('target', '<b>&"\'`${x}', 'a</svg>', '#e2be7d');
const injDoc = decodeURIComponent(inj.slice(inj.indexOf(',') + 1));
if (injDoc.includes('<b>')) problems.push('текст не экранирован');
if (injDoc.split('&lt;').length - 1 < 2) problems.push('текст вошёл в SVG без экранирования');
if (/\][^>]*>/.test(inj) || />[^<]*<b>/.test(injDoc)) problems.push('текст создал тег внутри SVG');

// 5) статичная версия без SMIL, но с фигурами
const stillDoc = decodeURIComponent(app.courseArt2('eye', 'A', 'B', '#e2be7d').slice(app.courseArt2('eye','A','B','#e2be7d').indexOf(',') + 1));
if (process.env.STILL === '1' && /<animate/.test(stillDoc)) problems.push('при reduced-motion остались анимации');

// 6) префикс data: и размер в КБ
const sample = decodeURIComponent(app.courseArt2('key', 'ДВОРЕЦ ПАМЯТИ', 'СКВОРЕШНИК', '#9fb8d6').slice(app.courseArt2('key','x','y','#9fb8d6').indexOf(',') + 1));
console.log('проверено покрытие : ' + keys.length + ' ключей x ' + accents.length + ' акцентов x 2 вида');
console.log('самый длинный URI  : ' + maxU + ' символов (' + maxK + ')');
console.log('example svg len    : ' + sample.length + ' символов');
console.log('SVIL:OK');
if (problems.length) { console.log('PROBLEMS:'); problems.slice(0, 20).forEach(p => console.log('  - ' + p)); process.exit(1); }
console.log('ЖИВАЯ ПРОВЕРКА ОБЛОЖЕК ПРОЙДЕНА');
"""


def find_node() -> str | None:
    """Путь к Node: сначала известный путь рантайма, потом PATH."""
    import shutil
    for c in NODE_CANDIDATES:
        if c.exists():
            return str(c)
    return shutil.which("node")


def live_check(block: str, keys: list[str]) -> list[str]:
    """Исполняет блок в Node и проверяет реальную отрисовку."""
    import os
    import subprocess
    import tempfile

    node = find_node()
    if not node:
        print("ВНИМАНИЕ: Node не найден — живая проверка пропущена")
        return []
    work = Path(tempfile.mkdtemp())
    js = work / "block.js"
    js.write_text(block, encoding="utf-8", newline="")
    hn = work / "harness.js"
    hn.write_text(NODE_HARNESS, encoding="utf-8", newline="")
    problems = []
    for still in ("0", "1"):
        env = dict(os.environ, STILL=still)
        r = subprocess.run([node, str(hn), str(js), json.dumps(keys), str(MAX_URI)],
                           capture_output=True, text=True, encoding="utf-8",
                           errors="replace", env=env)
        mode = "reduced-motion" if still == "1" else "обычный режим"
        print(f"\n--- живая проверка ({mode}) ---")
        print(r.stdout.rstrip())
        if r.returncode != 0:
            problems.append(f"живая проверка ({mode}) не прошла: {r.stderr.strip()[:400]}")
    return problems


# ---------------------------------------------------------------------------
# Сборка и запуск
# ---------------------------------------------------------------------------
def build_block(keys: list[str]) -> tuple[str, dict[str, tuple[str, str]]]:
    scenes = {}
    for key in keys:
        svg = scene_svg(key, BASE_ACC)
        scenes[key] = (svg, strip_animation(svg))
    return build_js(keys, scenes), scenes


def report(keys: list[str], scenes: dict, block: str, old_len: int, new_len: int, html_before: str) -> int:
    """Печатает статистику. Возвращает код выхода."""
    problems = []
    problems += check_coverage(keys)
    problems += check_uri_sizes(keys)

    sizes = {k: block_size(v[0]) for k, v in scenes.items()}
    avg = sum(sizes.values()) // max(1, len(sizes))
    mx = max(sizes.items(), key=lambda kv: kv[1]) if sizes else ("-", 0)

    print(f"Ключей ART_ICONS      : {len(keys)}")
    print(f"Сцен нарисовано       : {len(scenes)}  (по 2 варианта: с анимацией и статичная)")
    print(f"Ключи                 : {', '.join(sorted(keys))}")
    print(f"Средняя сцена         : {avg} байт SVG")
    print(f"Самая большая сцена   : {mx[0]} — {mx[1]} байт")
    print(f"Размер JS-блока       : {block_size(block)} байт")
    print(f"index.html до         : {old_len} байт")
    print(f"index.html после      : {new_len} байт")
    print(f"Прирост               : {new_len - old_len} байт ({(new_len - old_len) / 1024:.1f} КБ)")

    # Веса: блок вписывается в лимит.
    if block_size(block) > MAX_BLOCK:
        problems.append(f"блок {block_size(block)} байт > лимита {MAX_BLOCK}")
    if new_len - old_len > MAX_BLOCK:
        problems.append(f"прирост {new_len - old_len} байт > {MAX_BLOCK}")

    # Внешних URL картинок быть не должно (CSP img-src 'self' data:).
    # Единственное допустимое исключение — xmlns пространства SVG:
    # это не запрос в сеть, а просто идентификатор пространства имён.
    external = [u for u in re.findall(r"https?://[^\s\"'`<>)]+", block)
                if u.rstrip("/") != "http://www.w3.org/2000/svg"]
    if external:
        problems.append(f"в блоке есть внешние ссылки (CSP их заблокирует): {external[:3]}")
    # Реальные data:URI существуют только в рантайме (собираются из сцен),
    # поэтому в самом блоке проверяем обратное: что картинка рисуется кодом
    # и идёт через svgUri, а не подгружается с сервера.
    if "function svgUri" not in html_before:
        problems.append("в index.html нет svgUri — data:URI будет не из чего собирать")
    if "svgUri(" not in block:
        problems.append("блок не собирает data:URI (нет вызовов svgUri)")
    if "<img" in block or "<image" in block:
        problems.append("в блоке появилось <img>/<image> — внешняя картинка в SVG недопустима")

    # Отчёт о мотивах.
    print("\nСцена по ключам:")
    for key in sorted(keys):
        print(f"  {key:<12} {MOTIFS.get(key, '?')}")

    if problems:
        print("\nПРОБЛЕМЫ:")
        for p in problems:
            print("  -", p)
        return 1

    # Живая проверка: блок исполняется в Node и реально строит обложки.
    problems += live_check(block, keys)
    if problems:
        print("\nПРОБЛЕМЫ (живая проверка):")
        for p in problems:
            print("  -", p)
        return 1

    print("\nГЕНЕРАТОР: проверки пройдены")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Генератор SVG-обложек курсов")
    ap.add_argument("--apply", action="store_true", help="записать блок в index.html")
    ap.add_argument("--revert", action="store_true", help="вернуть пустые маркеры")
    ap.add_argument("--check", action="store_true", help="только проверить текущее состояние")
    args = ap.parse_args(argv)

    if not HTML.exists():
        print(f"FAIL: нет файла {HTML}")
        return 1

    html = read_html()
    keys = icon_keys(html)
    old_len = len(html.encode("utf-8"))
    old_block = current_block(html)

    if args.revert:
        new_html = revert(html)
        HTML.write_text(new_html, encoding="utf-8", newline="")
        print(f"Блок арта очищен. index.html: {old_len} -> {len(new_html.encode('utf-8'))} байт")
        return 0

    block, scenes = build_block(keys)
    new_html = apply_block(html, block)
    new_len = len(new_html.encode("utf-8"))

    rc = report(keys, scenes, block, old_len, new_len, html)

    if args.check:
        # В файле уже должен лежать актуальный блок.
        actual = current_block(html)
        print(f"\nТекущий блок в index.html: {block_size(actual)} байт")
        if actual.strip() != block.strip():
            print("ГЕНЕРАТОР: index.html УСТАРЕЛ — запустите --apply")
            return 1
        print("ГЕНЕРАТОР: index.html актуален")
        return rc

    if args.apply:
        if rc != 0:
            print("\nНе записываю: есть проблемы выше.")
            return rc
        if new_html == html:
            print("\nindex.html уже актуален — запись не нужна")
            return 0
        # ВАЖНО: писать надо через Python с encoding='utf-8' и newline="".
        # PowerShell Get-Content/Set-Content по умолчанию берёт ANSI (cp1251)
        # и превращает русский текст в «РЎС…РµРјР°».
        HTML.write_text(new_html, encoding="utf-8", newline="")
        print(f"\nЗаписано в {HTML}")
        print(f"Было {old_block and block_size(old_block)} байт блока, стало {block_size(block)} байт.")
        return 0

    print("\n(Dry-run. Для записи запустите с --apply)")
    return rc


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
