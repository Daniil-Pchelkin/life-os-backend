"""Общие фикстуры pytest для бэкенда.

Кеши в процессе живут между тестами: разрешённый доступ на 60 секунд и
настройки версии. В проде это ускоряет запросы, но в тестах один и тот же
telegram_id встречается в разных сценариях, поэтому кеши чистим перед
каждым тестом.
"""

import pytest


@pytest.fixture(autouse=True)
def _reset_process_caches():
    import access
    import app_version

    access._ALLOWED_CACHE.clear()
    app_version._SETTINGS_CACHE["data"] = None
    app_version._SETTINGS_CACHE["ts"] = 0.0
    app_version._DEFAULTS_READY = False
    yield
    access._ALLOWED_CACHE.clear()
    app_version._SETTINGS_CACHE["data"] = None
    app_version._SETTINGS_CACHE["ts"] = 0.0
    app_version._DEFAULTS_READY = False
