# -*- coding: utf-8 -*-
"""Проверка видеороликов курсов: существование и разрешение на встраивание.

Зачем: видео открывается в iframe внутри приложения. Если автор запретил
встраивание или ролик удалён, пользователь видит «ошибка воспроизведения».
Проверяем всё ДО публикации через официальный oEmbed-эндпоинт YouTube:
  * 200 -> ролик существует и встраивание разрешено;
  * 401/403 -> встраивание запрещено автором;
  * 404 -> ролик удалён или приватный.

Запуск:
    cd life-os-backend
    python check_videos.py                  # проверить все
    python check_videos.py --course c_reading
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"
COURSES_DIR = HTML.parent / "js" / "data" / "courses"
YT_IN_URL = re.compile(
    r"(?:youtube(?:-nocookie)?\.com/(?:watch\?v=|embed/|shorts/|live/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})"
)
# Прокси нужен, если api.telegram.org / youtube.com недоступны напрямую.
# Явно задаём HTTPS_PROXY / HTTP_PROXY перед запуском (например
# http://127.0.0.1:10809). Переменную TELEGRAM_PROXY (socks5) здесь
# использовать нельзя: urllib не умеет socks без сторонней библиотеки.
HTTP_PROXY = os.environ.get("HTTPS_PROXY") or os.environ.get("HTTP_PROXY") or ""

# Идентификаторы, которые уже известны как недоступные для встраивания.
KNOWN_BLOCKED = {
    # добавляйте сюда id и причину, если проверка станет нестабильной
}


def extract_videos(text: str):
    """Возвращает список (course_id, lesson_index, video_id).

    Данные курсов теперь лежат в js/data/courses/c_*.js (catalog.js — их
    собранная копия, её не сканируем). Поле video: может быть как
    11-символьным ID, так и ссылкой YouTube — нормализуем как renderer.
    """
    out = []
    files = sorted(p for p in COURSES_DIR.glob("c_*.js") if p.name != "catalog.js")
    if not files:
        raise SystemExit("НЕ НАЙДЕНЫ файлы курсов js/data/courses/c_*.js")
    for path in files:
        src = path.read_text(encoding="utf-8")
        cm = re.search(r'\bid:\s*"(c_[a-z0-9_]+)"', src)
        cid = cm.group(1) if cm else path.stem
        idx = 0
        for vm in re.finditer(r'\bvideo:\s*"([^"]+)"', src):
            raw = vm.group(1).strip()
            vid = raw if re.fullmatch(r"[A-Za-z0-9_-]{11}", raw) else ""
            if not vid:
                um = YT_IN_URL.search(raw)
                if um:
                    vid = um.group(1)
            if vid:
                out.append((cid, idx, vid))
                idx += 1
    return out


def extract_deep_videos(text: str):
    """Видео из DEEP_CONTENT (поле videoId), если оно появится."""
    out = []
    m = re.search(r"const DEEP_CONTENT = \{([\s\S]*?)\n        \};", text)
    if not m:
        return out
    for cm in re.finditer(r'"(c_[a-z0-9_]+)":\s*\[([\s\S]*?)\n            \]', m.group(1)):
        cid = cm.group(1)
        idx = 0
        for lm in re.finditer(r'videoId:\s*"([A-Za-z0-9_-]{11})"', cm.group(2)):
            out.append((cid, idx, lm.group(1)))
            idx += 1
    return out


def oembed(video_id: str, timeout: float = 20.0, retries: int = 3):
    """Возвращает (ok, title_or_reason, is_network_error).

    Сетевые сбои (proxy, таймаут) повторяем: иначе проверка даёт ложные
    «недоступные» ролики, которые на самом деле существуют.
    """
    if video_id in KNOWN_BLOCKED:
        return False, "заранее известно: " + KNOWN_BLOCKED[video_id], False
    url = "https://www.youtube.com/oembed?" + urllib.parse.urlencode(
        {"url": f"https://www.youtube.com/watch?v={video_id}", "format": "json"})

    # Явный прокси через opener: urllib уважает HTTP(S)_PROXY для https,
    # но при проксировании туннеля иногда нужен явный ProxyHandler.
    handlers = []
    if HTTP_PROXY:
        handlers.append(urllib.request.ProxyHandler(
            {"http": HTTP_PROXY, "https": HTTP_PROXY}))
    opener = urllib.request.build_opener(*handlers)

    last_err = ""
    for attempt in range(retries):
        req = urllib.request.Request(url, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
        try:
            with opener.open(req, timeout=timeout) as r:
                data = json.loads(r.read().decode("utf-8"))
                return True, data.get("title", ""), False
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                return False, "встраивание запрещено автором", False
            if e.code == 404:
                return False, "ролик удалён или приватный", False
            last_err = f"HTTP {e.code}"
        except Exception as e:
            last_err = f"сеть: {type(e).__name__}"
        time.sleep(1.5 * (attempt + 1))
    return False, last_err, True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--course", help="проверить только один курс")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--delay", type=float, default=0.25)
    args = ap.parse_args()

    text = HTML.read_text(encoding="utf-8")
    videos = extract_videos(text) + extract_deep_videos(text)
    if not videos:
        print("Видео не найдено (в курсах используются поисковые запросы).")
        return 0

    if args.course:
        videos = [v for v in videos if v[0] == args.course]
    if args.limit:
        videos = videos[: args.limit]

    print(f"проверяем роликов: {len(videos)}")
    print(f"прокси: {HTTP_PROXY or '(нет)'}\n")

    bad = []
    netfail = []
    ids = [v[2] for v in videos]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        print(f"ВНИМАНИЕ: повторяющиеся id: {sorted(dupes)}\n")

    for n, (cid, idx, vid) in enumerate(videos, 1):
        ok, info, is_net = oembed(vid)
        mark = "OK  " if ok else ("NET " if is_net else "FAIL")
        print(f"[{n:3}/{len(videos)}] {mark} {cid}[{idx}] {vid}  {info[:70]}")
        if not ok:
            (netfail if is_net else bad).append((cid, idx, vid, info))
        time.sleep(args.delay)

    print("\n" + "-" * 60)
    if netfail:
        print(f"НЕ ПРОВЕРЕНО ИЗ-ЗА СЕТИ: {len(netfail)}")
        for cid, idx, vid, why in netfail:
            print(f"  - {cid}[{idx}] {vid}: {why}")
        print("  Проверьте прокси (HTTPS_PROXY) и запустите снова.")
    if bad:
        print(f"\nНЕДОСТУПНЫХ РОЛИКОВ: {len(bad)}")
        for cid, idx, vid, why in bad:
            print(f"  - {cid}[{idx}] {vid}: {why}")
        print("\nЗамените эти id или уберите поле videoId у урока —")
        print("тогда останется поисковый запрос.")
        return 1
    if netfail:
        return 2
    print(f"ВСЕ {len(videos)} РОЛИКОВ ДОСТУПНЫ ДЛЯ ВСТРАИВАНИЯ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
