"""Интерактивный установщик конфигурации AXIOM // LIFE_OS.

Задаёт по одному вопросу, проверяет каждый ответ (формат токена, https,
реальный доступ к URL и т.п.) и записывает `.env`.

    cd life-os-backend
    python setup_env.py

Зачем: без этой конфигурации бот и API не стартуют (fail-closed).
Скрипт не требует знаний Python и не показывает секреты на экране.
"""

from __future__ import annotations

import getpass
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ENV_PATH = Path(__file__).parent / ".env"

# ANSI-цвета (на Windows включаем терминал, если возможно)
try:
    import ctypes
    ctypes.windll.kernel32.SetConsoleMode(ctypes.windll.kernel32.GetStdHandle(-11), 7)
except Exception:
    pass

B = "\033[1m"
D = "\033[2m"
G = "\033[92m"
Y = "\033[93m"
R = "\033[91m"
C = "\033[96m"
X = "\033[0m"


def say(text: str = "") -> None:
    print(text)


def ok(text: str) -> None:
    print(f"  {G}✓{X} {text}")


def warn(text: str) -> None:
    print(f"  {Y}!{X} {text}")


def bad(text: str) -> None:
    print(f"  {R}✗{X} {text}")


def hint(text: str) -> None:
    print(f"  {D}{text}{X}")


def ask(prompt: str, *, default: str = "", secret: bool = False) -> str:
    shown = f"{C}{prompt}{X}"
    if default and not secret:
        shown += f" {D}[{default}]{X}"
    shown += " → "
    while True:
        try:
            raw = getpass.getpass(shown) if secret else input(shown)
        except (EOFError, KeyboardInterrupt):
            say("\nОтменено.")
            sys.exit(1)
        raw = raw.strip()
        if raw:
            return raw
        if default:
            return default
        bad("Пустой ответ — заполните, пожалуйста.")


# ---------------------------------------------------------------------------
# Проверки
# ---------------------------------------------------------------------------

def validate_token(token: str) -> str | None:
    """Возвращает текст ошибки или None, если всё хорошо."""
    if not re.fullmatch(r"\d{5,15}:[A-Za-z0-9_\-]{30,}", token):
        return ("Формат неверный. Токен выглядит так: "
                "123456789:AAH5xQ... (цифры, двоеточие, длинная строка)")
    return None


def check_token_live(token: str) -> str | None:
    """Спрашивает у Telegram, существует ли бот. Возвращает username или ошибку."""
    try:
        ctx = ssl.create_default_context()
        with urllib.request.urlopen(
            f"https://api.telegram.org/bot{token}/getMe", timeout=20, context=ctx
        ) as resp:
            data = json.loads(resp.read().decode())
        if not data.get("ok"):
            return "Telegram не признал токен."
        return "@" + data["result"]["username"]
    except urllib.error.HTTPError as e:
        if e.code == 401:
            return "Telegram отверг токен (401 Unauthorized). Проверьте, не отозван ли он."
        return f"Ошибка Telegram: HTTP {e.code}"
    except Exception as e:
        # Нет сети — не блокируем установку
        return f"__offline__{e}"


def validate_url(url: str, *, label: str) -> str | None:
    p = urlparse(url)
    if p.scheme != "https":
        return f"{label} должен начинаться с https:// (сейчас: {p.scheme or 'нет схемы'})"
    if not p.netloc or "." not in p.netloc:
        return f"{label} должен содержать домен, например https://my-app.vercel.app"
    if p.query or p.fragment:
        return f"{label} не должен содержать ? или #"
    return None


def check_url_reachable(url: str) -> bool:
    try:
        ctx = ssl.create_default_context()
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20, context=ctx) as resp:
            return 200 <= resp.status < 400
    except Exception:
        return False


def validate_db_url(url: str) -> str | None:
    p = urlparse(url)
    if not p.scheme.startswith("postgres"):
        return "Строка должна начинаться с postgresql:// или postgres://"
    if not p.hostname:
        return "В строке не найден хост (host)."
    if "sslmode" not in (p.query or ""):
        return "нет параметра sslmode=require (Neon и Render требуют TLS)"
    return None


# ---------------------------------------------------------------------------
# Интерактивный сценарий
# ---------------------------------------------------------------------------

results: dict[str, str] = {}
warnings: list[str] = []

BANNER = f"""
{B}{C}══════════════════════════════════════════════════════════════{X}
{B}  AXIOM // LIFE_OS — настройка конфигурации{X}
{B}{C}══════════════════════════════════════════════════════════════{X}

Сейчас соберём файл {B}.env{X}. Нужно 4 обязательных значения.
Где их взять — пишу перед каждым вопросом.

{D}Enter на вопрос — оставить значение по умолчанию (если оно есть).{X}
"""


def run_setup() -> None:
    """Интерактивный сценарий. Отделён от валидаторов, чтобы их можно было
    тестировать без запуска ввода."""
    _run_setup_impl()


def _run_setup_impl() -> None:
    say(BANNER)

    # --- 1. BOT_TOKEN ------------------------------------------------------

    say(f"{B}[1/4] ТОКЕН БОТА{X}")
    say("  Где взять: Telegram → напишите боту @BotFather → /mybots →")
    say("  выберите бота → API Token  (или /token, если бот один).")
    say("  Если бота ещё нет: @BotFather → /newbot → придумайте имя.")
    hint("Токен — секрет. Он не отобразится на экране при вводе.")
    say()
    while True:
        token = ask("Токен бота", secret=True)
        err = validate_token(token)
        if err:
            bad(err)
            continue
        live = check_token_live(token)
        if live and live.startswith("@") and not live.startswith("@_"):
            ok(f"Токен рабочий. Бот: {B}{live}{X}")
            results["BOT_USERNAME"] = live.lstrip("@")
            break
        if live and live.startswith("__offline__"):
            warn(f"Не удалось проверить онлайн ({live[11:40]}) — сохраню как есть.")
            results["BOT_TOKEN"] = token
            break
        bad(str(live))
    results["BOT_TOKEN"] = token
    say()

    # --- 2. WEBAPP_URL ---------------------------------------------------------

    say(f"{B}[2/4] АДРЕС ПРИЛОЖЕНИЯ (Mini App){X}")
    say("  Это https-ссылка, где лежит index.html из life-os-frontend/.")
    say("  Варианты:")
    say("    • Vercel:  залейте папку life-os-frontend → получите https://xxx.vercel.app")
    say("    • Netlify: то же самое, перетащите папку на app.netlify.com/drop")
    say("    • Свой домен: https://app.ваш-домен.ru")
    say()
    while True:
        webapp = ask("URL приложения", default="")
        err = validate_url(webapp, label="WEBAPP_URL")
        if err:
            bad(err)
            continue
        webapp = webapp.rstrip("/")
        if check_url_reachable(webapp):
            ok(f"Страница отвечает: {B}{webapp}{X}")
        else:
            warn("Сайт сейчас недоступен. Это нормально, если ещё не задеплоен —")
            warn("но Mini App не откроется, пока там не будет index.html.")
            warnings.append("WEBAPP_URL сейчас не отвечает")
        results["WEBAPP_URL"] = webapp
        results["ALLOWED_ORIGINS"] = webapp
        break
    say()

    # --- 3. DATABASE_URL -------------------------------------------------------

    say(f"{B}[3/4] БАЗА ДАННЫХ (PostgreSQL){X}")
    say("  Бесплатный вариант — {B}Neon{X}: neon.tech → Sign up → Create project →")
    say("  в панели проекта откройте {B}Connection string{X} и скопируйте строку целиком.")
    say("  Она выглядит так:")
    hint("postgresql://user:pass@ep-xxx.aws.neon.tech/neondb?sslmode=require")
    say()
    say(f"  {Y}Можно пропустить:{X} нажмите Enter — бот запустится в урезанном режиме")
    say("  (без рейтинга, подписки и оплаты — прогресс будет только в телефоне).")
    say()
    while True:
        db = ask("DATABASE_URL (Enter — пропустить)", default="-")
        if db == "-":
            results["DATABASE_URL"] = ""
            warn("Пропущено. Подписка и оплата не будут работать.")
            warnings.append("DATABASE_URL не задан — нет подписки и оплаты")
            break
        err = validate_db_url(db)
        if err:
            bad(err)
            continue
        if "password" in db.lower() and "YOUR" in db:
            bad("Похоже, остался шаблон из примера — вставьте настоящую строку.")
            continue
        ok("Строка подключения принята.")
        results["DATABASE_URL"] = db
        break
    say()

    # --- 4. MODERATOR_IDS ------------------------------------------------------

    say(f"{B}[4/4] ВАШ TELEGRAM ID (для модерации){X}")
    say("  Нужен, чтобы вы могли одобрять чужие тренировки.")
    hint("Как узнать: запустите бота и отправьте ему /id — он ответит числом.")
    say()
    mod = ask("Ваш Telegram ID (Enter — пропустить)", default="-")
    if mod == "-":
        results["MODERATOR_IDS"] = ""
        warn("Пропущено. Модерация будет недоступна никому.")
    else:
        digits = re.findall(r"\d+", mod)
        if not digits:
            bad("Нужны только цифры, например 123456789.")
            results["MODERATOR_IDS"] = ""
        else:
            results["MODERATOR_IDS"] = ",".join(digits)
            ok(f"Модератор: {', '.join(digits)}")

    # ---------------------------------------------------------------------------
    # Запись .env
    # ---------------------------------------------------------------------------

    say()
    if ENV_PATH.exists():
        say(f"{Y}Файл {ENV_PATH.name} уже существует.{X}")
        answer = ask("Заменить его? (д/н)", default="н").lower()
        if answer not in ("д", "y", "yes", "да"):
            say("Оставлен прежний файл. Ничего не изменено.")
            sys.exit(0)

    content = f"""# AXIOM // LIFE_OS — сгенерировано setup_env.py
    # НЕ коммитить в git и НЕ показывать никому: содержит секреты.

    BOT_TOKEN={results['BOT_TOKEN']}
    WEBAPP_URL={results['WEBAPP_URL']}
    BOT_USERNAME={results.get('BOT_USERNAME', '')}
    DATABASE_URL={results['DATABASE_URL']}
    ALLOWED_ORIGINS={results['ALLOWED_ORIGINS']}
    MODERATOR_IDS={results['MODERATOR_IDS']}

    INIT_DATA_MAX_AGE_SECONDS=86400
    ENABLE_DOCS=0
    LOG_LEVEL=INFO
    """
    ENV_PATH.write_text(content, encoding="utf-8")

    say(f"{B}{G}══════════════════════════════════════════════════════════════{X}")
    say(f"{B}{G}  ГОТОВО: создан файл {ENV_PATH}{X}")
    say(f"{B}{G}══════════════════════════════════════════════════════════════{X}")
    say()

    if warnings:
        say(f"{Y}Обратите внимание:{X}")
        for w in warnings:
            say(f"  • {w}")
        say()

    bot_username = results.get("BOT_USERNAME") or "<username_бота>"
    webapp_url = results["WEBAPP_URL"]

    say(f"{B}Что сделать дальше:{X}\n")
    say(f"  {B}1.{X} Загрузить базу (один раз, нужен psql или панель Neon → SQL Editor):")
    say(f"     {D}psql \"$env:DATABASE_URL\" -f schema.sql{X}")
    say()
    say(f"  {B}2.{X} Запустить API:")
    say(f"     {D}uvicorn main:app --host 0.0.0.0 --port 8000{X}")
    say()
    say(f"  {B}3.{X} Запустить бота:")
    say(f"     {D}python bot.py{X}")
    say()
    say(f"  {B}4.{X} Привязать приложение к боту в @BotFather:")
    say(f"     {D}/mybots{X} → ваш бот → {D}Bot Settings{X} → {D}Menu Button{X} →")
    say(f"     указать {C}{webapp_url}{X}")
    say()
    say(f"  {B}5.{X} Проверить: откройте {C}https://t.me/{bot_username}{X} → /start")
    say(f"     и отправьте /id — увидите свой ID (можно вписать в MODERATOR_IDS).")
    say()
    say(f"  {D}Файл .env уже исключён в .gitignore и не попадёт в git.{X}")
