"""Раздача фронтенда (Synapse PWA) прямо с бэкенда.

Зачем: Vercel-деплой перестал обновляться после того, как репозиторий
стал приватным, и кнопка WebApp в боте показывала старую сборку. Render
же деплоится на каждый push, поэтому статика едет вместе с API.

Безопасность:
* отдаём только файлы из ``web/`` (StaticFiles не выходит за пределы
  каталога: ``..`` в пути отсекаются);
* CSP, referrer и frame-ancestors задаёт сама страница через ``<meta>``
  в index.html — серверные заголовки здесь не дублируем, иначе жёсткий
  ``default-src 'none'`` из security.py сломает приложение;
* для статики ставим ``X-Content-Type-Options: nosniff`` и короткий
  кеш, чтобы обновления подхватывались без ручной чистки кеша.
"""

from __future__ import annotations

import os

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

#: Каталог, куда scripts/sync_web.py складывает собранный www/.
WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")

#: Заголовок-маркер: middleware в main.py по нему понимает, что ответ —
#: статика, и не навешивает API-шные CSP/COOP/X-Frame-Options.
STATIC_MARKER = "x-synapse-static"

#: index.html меняется с каждым релизом, остальное — раз в несколько.
_CACHE_HTML = "no-cache"
_CACHE_ASSET = "public, max-age=600"


class SiteFiles(StaticFiles):
    """StaticFiles с маркером и аккуратным кешированием."""

    async def get_response(self, path: str, scope):  # type: ignore[override]
        response = await super().get_response(path, scope)
        if response.status_code != 200:
            return response
        response.headers[STATIC_MARKER] = "1"
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        name = (path or "index.html").lower()
        if name.endswith(".html") or name in ("", "index.html"):
            response.headers["Cache-Control"] = _CACHE_HTML
        else:
            response.headers["Cache-Control"] = _CACHE_ASSET
        return response


def available() -> bool:
    """Есть ли собранная статика."""
    return os.path.isfile(os.path.join(WEB_DIR, "index.html"))


def index_file() -> FileResponse:
    """index.html для корня сайта (с маркером статики и no-cache)."""
    return FileResponse(
        os.path.join(WEB_DIR, "index.html"),
        media_type="text/html; charset=utf-8",
        headers={STATIC_MARKER: "1", "Cache-Control": _CACHE_HTML},
    )


def mount(app: FastAPI) -> bool:
    """Монтирует сайт на ``/``. Возвращает False, если сборки нет."""
    if not os.path.isdir(WEB_DIR):
        return False
    app.mount("/", SiteFiles(directory=WEB_DIR, html=True), name="site")
    return True
