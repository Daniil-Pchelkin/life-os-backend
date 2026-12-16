"""Проверка всех видео курсов на доступность.

ID берутся из исходных данных курсов js/data/courses/c_*.js (поле video:,
это может быть 11-символьный ID или ссылка YouTube). Раньше скрипт искал
любые 11-символьные строки в index.html и принимал за ролики CSS/DOM-id
(bottom-dock, splash-ring и т.п.). Собранный catalog.js не сканируем —
он дублирует те же данные; при необходимости DEEP_CONTENT.videoId из
index.html тоже проверяется.

Для каждой уникальной пары (videoId) запрашивает YouTube oEmbed:
  - 200        -> видео существует и РАЗРЕШЕНО к встраиванию;
  - 401/403    -> встраивание запрещено автором (в iframe будет ошибка);
  - 404        -> ролик удалён;
  - иное       -> проверить вручную.

Если встраивание запрещено, ролик в Mini App не будет играть при любых
настройках CSP/referrer — его нужно заменить.

Использование:
    python check_videos.py            # проверить всё
    python check_videos.py --only-id  # только video: (обязательные уроки)
"""

import concurrent.futures as cf
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

FRONTEND = Path(__file__).parent.parent / "life-os-frontend"
COURSES_DIR = FRONTEND / "js" / "data" / "courses"
HTML = FRONTEND / "index.html"
html_text = HTML.read_text(encoding="utf-8")
YT_IN_URL = re.compile(
    r"(?:youtube(?:-nocookie)?\.com/(?:watch\?v=|embed/|shorts/|live/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})"
)


def ids_from_sources():
    """video: из файлов курсов (кроме собранного catalog.js)."""
    found = []
    for path in sorted(COURSES_DIR.glob("c_*.js")):
        if path.name == "catalog.js":
            continue
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r'\bvideo:\s*"([^"]+)"', text):
            raw = m.group(1).strip()
            if re.fullmatch(r"[A-Za-z0-9_-]{11}", raw):
                found.append(raw)
            else:
                ym = YT_IN_URL.search(raw)
                if ym:
                    found.append(ym.group(1))
                elif raw:
                    print(f"  ПРЕДУПРЕЖДЕНИЕ {path.name}: video не распознан: {raw[:60]!r}")
    return found

only_required = "--only-id" in sys.argv

if only_required:
    ids = ids_from_sources()
    label = "обязательные video:"
else:
    ids = ids_from_sources() + re.findall(r'videoId:\s*"([A-Za-z0-9_-]{11})"', html_text)
    label = "все id:"

ids = sorted(set(ids))
print(f"{label} {len(ids)} уникальных роликов\n")


def probe(vid):
    url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
            return vid, 200, data.get("title", ""), data.get("author_name", "")
    except urllib.error.HTTPError as e:
        return vid, e.code, "", ""
    except Exception as e:
        return vid, -1, str(e)[:40], ""


results = []
with cf.ThreadPoolExecutor(max_workers=8) as pool:
    for r in pool.map(probe, ids):
        results.append(r)

ok, blocked, gone, other = [], [], [], []
for vid, code, title, author in results:
    if code == 200:
        ok.append((vid, title))
        print(f"  OK      {vid}  {title[:60]}")
    elif code in (401, 403):
        blocked.append(vid)
        print(f"  BLOCKED {vid}  встраивание запрещено автором -> НЕ ИГРАЕТ")
    elif code == 404:
        gone.append(vid)
        print(f"  GONE    {vid}  ролик удалён")
    else:
        other.append((vid, code))
        print(f"  ?{code:<5}  {vid}  {title}")

print()
print(f"Итого: OK={len(ok)}  встраивание запрещено={len(blocked)}  удалено={len(gone)}  неизвестно={len(other)}")

if blocked:
    print("\nЗаменить эти ID (встраивание запрещено, в Mini App будет ошибка):")
    for v in blocked:
        print("   ", v)
if gone:
    print("\nУдалённые ролики (заменить):")
    for v in gone:
        print("   ", v)

sys.exit(1 if (blocked or gone) else 0)
