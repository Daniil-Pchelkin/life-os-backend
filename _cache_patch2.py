import io
p = "access.py"
text = io.open(p, encoding="utf-8").read()

i = text.find("def check_access(telegram_id: int) -> AccessState:")
assert i != -1
# заменим заголовок функции на внутреннюю и добавим кеширующую обёртку перед ней
old_head = "def check_access(telegram_id: int) -> AccessState:"
new_head = '''#: Разрешённый доступ кешируем на минуту: один экран приложения делает
#: несколько запросов, и каждый заново читал подписку/пробный период из Neon.
#: Отказы НЕ кешируем: после оплаты доступ должен открыться сразу.
_ALLOWED_CACHE: dict = {}
_ALLOWED_TTL = 60.0


def check_access(telegram_id: int) -> AccessState:
    """Возвращает доступ, переиспользуя недавний положительный ответ."""
    import time as _time

    now = _time.monotonic()
    cached = _ALLOWED_CACHE.get(telegram_id)
    if cached is not None and now - cached[0] < _ALLOWED_TTL:
        return cached[1]
    state = _check_access_uncached(telegram_id)
    if state.allowed:
        if len(_ALLOWED_CACHE) > 5000:
            _ALLOWED_CACHE.clear()
        _ALLOWED_CACHE[telegram_id] = (now, state)
    else:
        _ALLOWED_CACHE.pop(telegram_id, None)
    return state


def _check_access_uncached(telegram_id: int) -> AccessState:'''
text = text.replace(old_head, new_head, 1)
io.open(p, "w", encoding="utf-8", newline="").write(text)
print("access cached")
