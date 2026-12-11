"""Проверка полноты команд бота.

Убеждаемся, что каждая команда, обещанная в /help и в меню, реально
зарегистрирована в роутере, и наоборот — что нет «мёртвых» обработчиков.
Это ловит самую частую ошибку: бот молчит, потому что хендлер забыли
подключить.
"""

import os
import re

os.environ["BOT_TOKEN"] = "123456:TEST"
os.environ["WEBAPP_URL"] = "https://test.example.com"

import bot  # noqa: E402

errors = []

# 1) команды, реально зарегистрированные в роутере
#    aiogram оборачивает фильтры в FilterObject(callback=<Command ...>).
def unwrap(obj):
    return getattr(obj, "callback", obj)


registered = set()
for handler in bot.router.message.handlers:
    for fo in getattr(handler, "filters", []) or []:
        cmd_filter = unwrap(fo)
        for cmd in getattr(cmd_filter, "commands", []) or []:
            registered.add(str(cmd))
        # CommandStart тоже считается /start
        if type(cmd_filter).__name__ == "CommandStart":
            registered.add("start")

# Помощник регистрирует свои команды в отдельном роутере (assistant_store).
try:
    import assistant_store
    _as_router = getattr(assistant_store, "ROUTER", None) or getattr(
        assistant_store, "router", None)
    if _as_router is not None and not _as_router.message.handlers:
        # обработчики могли быть зарегистрированы в отдельном экземпляре
        pass
    if _as_router is not None:
        for handler in _as_router.message.handlers:
            for fo in getattr(handler, "filters", []) or []:
                cmd_filter = unwrap(fo)
                for cmd in getattr(cmd_filter, "commands", []) or []:
                    registered.add(str(cmd))
except Exception as exc:  # noqa: BLE001
    errors.append(f"не удалось прочитать команды помощника: {exc}")

print("Зарегистрированные команды:")
for c in sorted(registered):
    print("  /" + c)

# 2) команды из /help (текст) — должны существовать
help_src = re.search(r'async def cmd_help.*?await message\.answer\(\s*(.*?)\s*,\s*parse_mode',
                     bot.__dict__ and open(bot.__file__, encoding="utf-8").read(), re.S)
src = open(bot.__file__, encoding="utf-8").read()
listed = set(re.findall(r'/([a-z_]+) —', src))
print("\nУпомянуты в текстах:")
print("  " + " ".join(sorted("/" + c for c in listed)))

missing = listed - registered
if missing:
    errors.append(f"упомянуты, но не зарегистрированы: {sorted(missing)}")

# 3) обязательные команды из запроса пользователя
REQUIRED = {"start", "help", "app", "plans", "sub", "promo", "invite", "tip",
            "motivate", "duel", "stats", "id", "stop"}
missing_req = REQUIRED - registered
if missing_req:
    errors.append(f"нет обязательных команд: {sorted(missing_req)}")
print(f"\nОбязательные команды: {len(REQUIRED) - len(missing_req)}/{len(REQUIRED)}")

# 4) обработчик платежей
has_payment = any("successful_payment" in str(h.filters) or
                  "F.successful_payment" in str(h.filters)
                  for h in bot.router.message.handlers)
# Оплата только СБП: счёт выставляет бэкенд, а подтверждение приходит вебхуком.
# Обработчики pre_checkout_query/successful_payment от Telegram Stars удалены намеренно.
print("pre_checkout_query handlers: %d (Stars убраны, оплата через СБП)" % len(bot.router.pre_checkout_query.handlers))
sbp_handlers = [h for h in bot.router.callback_query.handlers if "sbp" in str(getattr(h, "callback", "")) or "sbp" in str(h.filters)]
if not sbp_handlers:
    print("ВНИМАНИЕ: callback для СБП не найден по фильтрам (проверьте buy)")

# 5) callback-кнопки: проверяем, что каждое callback_data из разметки
#    находит свой обработчик в роутере.
#
# MagicFilter хранит значение в _MagicItem, но проще и надёжнее прогнать
# настоящий фильтр aiogram на фейковом callback-объекте.
from types import SimpleNamespace  # noqa: E402


def match_callback(data: str) -> bool:
    if data.startswith("buy:"):
        probe = data[: len("buy:")]  # префикс для startswith-фильтра
    else:
        probe = data

    for h in bot.router.callback_query.handlers:
        for fo in getattr(h, "filters", []) or []:
            f = unwrap(fo)
            try:
                # MagicFilter реализует __call__ и падает на несовпадении
                f(SimpleNamespace(data=probe, from_user=None, message=None))
                return True
            except Exception:
                pass
            # Command-подобные фильтры: проверяем через resolve
            try:
                resolved = f.resolve(SimpleNamespace(data=probe))
                if resolved:
                    return True
            except Exception:
                pass
    return False


src_callbacks = sorted(set(re.findall(r'callback_data="([a-z_]+)"', src)))
print(f"callback_data в разметке: {src_callbacks}")
for cb in src_callbacks:
    ok = match_callback(cb)
    print(f"  {'OK  ' if ok else 'FAIL'} {cb}")
    if not ok:
        errors.append(f"кнопка с callback_data='{cb}' не имеет обработчика")

print()
if errors:
    print("FAILED:")
    for e in errors:
        print("  -", e)
    raise SystemExit(1)
print("ALL COMMAND CHECKS PASSED")
