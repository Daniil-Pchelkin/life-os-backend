# -*- coding: utf-8 -*-
"""Генератор life-os-frontend/js/course_deep_extra.js.

Источник данных: <repo>/_cc/data.json
(cid -> номер модуля -> {text, tips: [3], vs, vl}); в text абзацы разделены
escape-последовательностью \\n (два символа: обратный слэш и n) — после разбора
JS получается строка с теми же двумя символами, как в старом файле.

Запуск: python -X utf8 life-os-backend/gen_course_deep_extra.py [data.json]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_DATA = os.path.join(ROOT, '_cc', 'data.json')
OUT = os.path.join(ROOT, 'life-os-frontend', 'js', 'course_deep_extra.js')

TEXT_EXTRA = {'c_psycho': range(11, 17), 'c_body': range(11, 13)}

HEADER = (
    '/* life-os: развёрнутые тексты модулей курсов.\n'
    '   Сгенерировано из course_plan.py (названия модулей) скриптом\n'
    '   life-os-backend/gen_course_deep_extra.py. Каждая запись:\n'
    '   { text, tips: [3], videoSearch, videoLabel }, ключ — номер модуля с единицы.\n'
    '   Абзацы в text разделены последовательностью \\n (обратный слэш и n). */\n'
)


def q(s):
    return json.dumps(s, ensure_ascii=False)


def qt(s):
    """строка для JS: \\n между абзацами превращаем в косую черту и n (два знака)"""
    s = s.replace('\n', '\\' + 'n')
    out = []
    for ch in s:
        if ch == '\\':
            out.append('\\' + '\\')
        elif ch == '"':
            out.append('\\' + '"')
        elif ch == '\r' or ch == '\n':
            raise ValueError('real newline in text')
        else:
            out.append(ch)
    return '"' + ''.join(out) + '"'


def emit_course(out, cid, recs, indent):
    pad = ' ' * indent
    out.append('%s%s: {\n' % (pad, q(cid)))
    keys = sorted(recs, key=int)
    for i, n in enumerate(keys):
        r = recs[n]
        out.append('%s    %s: {\n' % (pad, q(n)))
        out.append('%s        "text": %s,\n' % (pad, qt(r['text'])))
        out.append('%s        "tips": [\n' % pad)
        tips = r['tips']
        for j, t in enumerate(tips):
            out.append('%s            %s%s\n' % (pad, qt(t), ',' if j < len(tips) - 1 else ''))
        out.append('%s        ],\n' % pad)
        out.append('%s        "videoSearch": %s,\n' % (pad, qt(r['vs'])))
        out.append('%s        "videoLabel": %s\n' % (pad, qt(r['vl'])))
        out.append('%s    }%s\n' % (pad, ',' if i < len(keys) - 1 else ''))
    out.append('%s}%s\n' % (pad, ''))


def build(data):
    text_extra = {}
    extra_more = {}
    for cid, recs in data.items():
        for n in recs:
            if cid in TEXT_EXTRA and int(n) in TEXT_EXTRA[cid]:
                text_extra.setdefault(cid, {})[n] = recs[n]
            else:
                extra_more.setdefault(cid, {})[n] = recs[n]
    out = [HEADER, '(function () {\n', '    "use strict";\n\n', '    var DEEP_TEXT_EXTRA = {\n']
    ids = sorted(text_extra)
    for i, cid in enumerate(ids):
        emit_course(out, cid, text_extra[cid], 8)
        out.append(',\n' if i < len(ids) - 1 else '\n')
    out.append('    };\n\n    var DEEP_EXTRA_MORE = {\n')
    ids = sorted(extra_more)
    for i, cid in enumerate(ids):
        emit_course(out, cid, extra_more[cid], 8)
        out.append(',\n' if i < len(ids) - 1 else '\n')
    out.append('    };\n\n')
    out.append('    window.DEEP_TEXT_EXTRA = DEEP_TEXT_EXTRA;\n')
    out.append('    window.DEEP_EXTRA_MORE = DEEP_EXTRA_MORE;\n')
    out.append('})();\n')
    return ''.join(out)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_DATA
    with open(src, encoding='utf-8') as f:
        data = json.load(f)
    js = build(data)
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(js)
    nrec = sum(len(v) for v in data.values())
    print('записано %s: %d курсов, %d записей; байт: %d' % (OUT, len(data), nrec, len(js.encode('utf-8'))))


if __name__ == '__main__':
    main()
