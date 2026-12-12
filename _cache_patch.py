import io
p = "app_version.py"
text = io.open(p, encoding="utf-8").read()

old = '''def load_settings() -> dict[str, str]:
    """Читает настройки из БД; бросает исключение, если БД недоступна."""
    with _fast_connection() as conn, subscriptions.cursor(conn) as cur:
        ensure_defaults(cur)
        return fetch_settings(cur)
'''
new = '''#: Заполняем таблицу дефолтами один раз за жизнь процесса: это лишние
#: round-trip к Neon на каждом запросе версии.
_DEFAULTS_READY = False
_SETTINGS_CACHE: dict = {"ts": 0.0, "data": None}
_SETTINGS_TTL = 60.0


def load_settings() -> dict[str, str]:
    """Читает настройки из БД; бросает исключение, если БД недоступна."""
    global _DEFAULTS_READY
    with _fast_connection() as conn, subscriptions.cursor(conn) as cur:
        if not _DEFAULTS_READY:
            ensure_defaults(cur)
            _DEFAULTS_READY = True
        return fetch_settings(cur)
'''
assert text.count(old) == 1
text = text.replace(old, new)

old2 = '''def load_settings_safe() -> dict[str, str]:
    """Как ``load_settings``, но при любой ошибке БД возвращает env-дефолты."""
    try:
        return load_settings()
    except Exception as exc:  # noqa: BLE001 — эндпоинт не должен падать
        logger.warning(
            "app_settings недоступны, отдаю env-дефолты: %s", type(exc).__name__
        )
        return env_defaults()
'''
new2 = '''def load_settings_safe() -> dict[str, str]:
    """Как ``load_settings``, но при любой ошибке БД возвращает env-дефолты."""
    import time as _time

    cache = _SETTINGS_CACHE
    now = _time.monotonic()
    if cache["data"] is not None and now - cache["ts"] < _SETTINGS_TTL:
        return dict(cache["data"])
    try:
        data = load_settings()
    except Exception as exc:  # noqa: BLE001 — эндпоинт не должен падать
        logger.warning(
            "app_settings недоступны, отдаю env-дефолты: %s", type(exc).__name__
        )
        return env_defaults()
    cache["data"] = dict(data)
    cache["ts"] = now
    return dict(data)
'''
assert text.count(old2) == 1
text = text.replace(old2, new2)
io.open(p, "w", encoding="utf-8", newline="").write(text)
print("app_version cached")
