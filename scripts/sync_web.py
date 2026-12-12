"""Копирует собранный фронтенд (www/) в web/ бэкенда.

Зачем: Synapse раздаётся с Render, а не с Vercel (Vercel перестал
деплоить после перевода репозитория в приватный). Render деплоится на
каждый push, поэтому статика должна лежать в этом репозитории.

Порядок выкладки фронтенда:

    cd ../life-os-frontend
    node scripts/build-www.mjs          # index.html + js/version.js + ...
    cd ../life-os-backend
    python scripts/sync_web.py          # www/ -> web/
    git add web && git commit -m "chore(web): sync frontend" && git push

Путь к фронтенду можно переопределить: FRONTEND_DIR=... python scripts/sync_web.py
"""

from __future__ import annotations

import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
DEFAULT_FRONTEND = os.path.join(os.path.dirname(BACKEND), "life-os-frontend")
FRONTEND = os.environ.get("FRONTEND_DIR", DEFAULT_FRONTEND)
SRC = os.path.join(FRONTEND, "www")
DST = os.path.join(BACKEND, "web")


def main() -> int:
    if not os.path.isdir(SRC):
        print(f"нет {SRC} — сначала собери фронтенд: node scripts/build-www.mjs")
        return 2
    index = os.path.join(SRC, "index.html")
    if not os.path.isfile(index):
        print(f"нет {index} — сборка неполная")
        return 2

    if os.path.isdir(DST):
        shutil.rmtree(DST)
    shutil.copytree(SRC, DST)

    files = sum(len(fs) for _, _, fs in os.walk(DST))
    size = sum(
        os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(DST) for f in fs
    )
    print(f"web/: {files} файлов, {size / 1024 / 1024:.2f} МБ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
