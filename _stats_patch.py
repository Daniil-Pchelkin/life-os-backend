import io
p = "subscriptions.py"
text = io.open(p, encoding="utf-8").read()

old = '''_POOL_LOCK = threading.Lock()
_CONNECTION_POOL = None
_POOL_URL = ""
'''
new = '''_POOL_LOCK = threading.Lock()
_CONNECTION_POOL = None
_POOL_URL = ""

#: Диагностика пула для /health: видно, реально ли переиспользуются
#: соединения или каждый запрос падает в запасной путь.
POOL_STATS = {"created": 0, "pool_hits": 0, "fallbacks": 0, "last_error": ""}
'''
assert text.count(old) == 1
text = text.replace(old, new)

old2 = '''            _POOL_URL = url
        return _CONNECTION_POOL
'''
new2 = '''            _POOL_URL = url
            POOL_STATS["created"] += 1
        return _CONNECTION_POOL
'''
assert text.count(old2) == 1
text = text.replace(old2, new2)

old3 = '''    try:
        pool = _get_pool(url)
        conn = _acquire(pool)
    except Exception:
        # Пул не поднялся (нет драйвера, база недоступна) — обычное соединение.
        pool = None
        conn = envload.db_connect(url, connect_timeout=int(timeout))
'''
new3 = '''    try:
        pool = _get_pool(url)
        conn = _acquire(pool)
        POOL_STATS["pool_hits"] += 1
    except Exception as exc:
        # Пул не поднялся (нет драйвера, база недоступна) — обычное соединение.
        POOL_STATS["fallbacks"] += 1
        POOL_STATS["last_error"] = type(exc).__name__ + ": " + str(exc)[:120]
        pool = None
        conn = envload.db_connect(url, connect_timeout=int(timeout))
'''
assert text.count(old3) == 1
text = text.replace(old3, new3)
io.open(p, "w", encoding="utf-8", newline="").write(text)
print("stats added")
