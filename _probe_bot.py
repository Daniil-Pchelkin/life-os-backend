# -*- coding: utf-8 -*-
"""Временный пробник: почему long-poll не доходит. Меряем поведение прокси."""
import asyncio
import os
import sys
import time

sys.stdout.reconfigure(encoding="utf-8")

import envload

envload.load_env()


async def timed(url, params, proxy, label, hard_stop=25.0):
    import aiohttp

    started = time.monotonic()

    async def call():
        async with aiohttp.ClientSession(proxy=proxy) as http:
            async with http.get(url, params=params) as resp:
                return resp.status, await resp.text()

    try:
        status, body = await asyncio.wait_for(call(), timeout=hard_stop)
        print(f"{label}: HTTP {status} за {time.monotonic() - started:.1f}с, {body[:120]!r}")
    except asyncio.TimeoutError:
        print(f"{label}: ЗАВИС на {hard_stop}с (ответа нет)")


async def main() -> None:
    token = os.environ["BOT_TOKEN"]
    socks = os.environ.get("TELEGRAM_PROXY") or None
    base = f"https://api.telegram.org/bot{token}"
    http_proxy = "http://127.0.0.1:10809"

    # 1) подтверждаем накопленное, чтобы дальше проверить пустой long-poll
    await timed(base + "/getUpdates", {"timeout": 0, "offset": 999999999}, socks, "confirm")

    # 2) пустой long-poll через socks
    await timed(base + "/getUpdates", {"timeout": 10}, socks, "socks5 long-poll (пусто)")

    # 3) пустой long-poll через http-прокси
    await timed(base + "/getUpdates", {"timeout": 10}, http_proxy, "http long-poll (пусто)")

    # 4) короткий опрос через socks
    await timed(base + "/getUpdates", {"timeout": 0}, socks, "socks5 short-poll")


asyncio.run(main())
