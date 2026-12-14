# Synapse на VPS (вместо Render)

Итог: один `docker compose` поднимает на VPS три вещи —
**API** (`uvicorn main:app`), **бота** (внутри API через webhook, без отдельного
воркера и без polling) и **Caddy** (HTTPS бесплатно и автоматически).
Postgres остаётся в Neon (можно перенести позже).

## 1. Арендовать VPS (5 минут)

Рекомендую:
- **Hetzner Cloud** — сервер `CX22` (2 vCPU, 4 GB, 40 GB), образ *Ubuntu 24.04*,
  локация Falkenstein/Helsinki/Nuremberg, ~€4–5/мес. В разделе Security
  добавь свой SSH-ключ (создаётся на Windows так:
  `ssh-keygen -t ed25519 -C synapse`, публичный ключ — `~/.ssh/id_ed25519.pub`).
- **Aeza** — от ~300 ₽/мес, Ubuntu 24.04, SSH-ключ или пароль.

После создания сервера получишь IP (например `203.0.113.10`).

## 2. Домен

Нужен домен, указывающий на IP (A-запись), например `api.example.com`.
Если домена нет — для быстрого старта подойдёт бесплатный `sslip.io`:
`203-0-113-10.sslip.io` автоматически резолвится в `203.0.113.10`.
Это имя можно потом заменить на нормальный домен.

## 3. Загрузить бэкенд и запустить (с Windows)

Из корня `TelegramProject`:

```powershell
powershell -ExecutionPolicy Bypass -File life-os-backend\deploy\upload.ps1 root@203.0.113.10
```

Скрипт упакует `life-os-backend` (без `.git`/кешей, `.env` войдёт), зальёт в
`/opt/synapse`, поставит Docker и вызовет `deploy/bootstrap.sh`.

**До первого запуска** на сервере должен быть `.env`. Если локальный
`life-os-backend\.env` уже есть — он уедет вместе с архивом, но проверь в нём:

```
DOMAIN=api.example.com
PUBLIC_BASE_URL=https://api.example.com
WEBAPP_URL=https://api.example.com
ALLOWED_ORIGINS=https://api.example.com
TELEGRAM_PROXY=
TELEGRAM_WEBHOOK=1
APP_BOT_USERNAME=Obsession_Learn_Bot
ADMIN_ID=1243113299
```

Вдруг чего-то нет — скопируй шаблон: `cp deploy/env.vps.example .env` и
заполни `BOT_TOKEN`, `DATABASE_URL`, `DOMAIN` и адреса. Прокси (`TELEGRAM_PROXY`)
на VPS в Европе должен быть **пустым** — Telegram там доступен напрямую.

## 4. Проверка

На сервере:

```bash
cd /opt/synapse
docker compose ps
docker compose logs -f api caddy      # ждём "telegram webhook установлен"
curl -fsS https://api.example.com/health
curl -fsS https://api.example.com/api/app/version
```

В логе API должно появиться `telegram webhook установлен: https://api.example.com/tg/webhook/...`.
С этого момента бот отвечает через вебхук — **локальный `python bot.py` на ПК
нужно выключить** (два режима одновременно не работают, pollin и webhook
конфликтуют). В боте проверь `/start`, `/promo`.

## 5. Переключить приложение на новый адрес

Адрес API зашит во фронтенде (`<meta name="api-base">` в `index.html`).
Скрипт сам поправит meta и CSP `connect-src`:

```powershell
cd life-os-frontend
node scripts/set-api-base.mjs https://api.example.com
node scripts/build-www.mjs
cd ..\life-os-backend
python scripts/sync_web.py
```

Дальше — обычный релиз приложения (версия + APK), чтобы старые установки
получили новый адрес:

1. `cd life-os-frontend; node scripts/sync-version.mjs --bump`
2. commit + push фронтенда (GitHub Actions соберёт APK и зальёт его на API)
3. закоммить и запушь бэкенд (новый `web/` + docker-файлы); на VPS:
   `cd /opt/synapse && bash deploy/update.sh` (или загрузи заново `upload.ps1`)
4. в боте (или через админку): `/set_version <новая версия> <заметки>`.
   Чтобы старые APK со старым адресом Render обновились, подними
   `min_supported_version` до новой версии — тогда приложение покажет
   обязательное обновление. (Старый APK проверяет обновление на старом
   адресе — держи Render-веб живым, пока пользователи не обновятся, или
   пришли им ссылку в боте: `https://t.me/Obsession_Learn_Bot?start=get_apk`.)
5. Кнопка меню бота / `WEBAPP_URL` теперь указывает на новый домен —
   Mini App откроется уже с VPS.

## 6. DNS и Telegram

Telegram-вебхук сам привязывается к `PUBLIC_BASE_URL`; после смены домена
перезапусти API (`docker compose restart api`), он переставит webhook.

## Что дальше (опционально)

- **Postgres на тот же VPS** вместо Neon — уберёт внешнюю зависимость.
  Тогда добавь в compose сервис `postgres:16-alpine` + volume и поменяй
  `DATABASE_URL` на `postgresql://synapse:ПАРОЛЬ@postgres:5432/synapse`,
  а данные перелей с Neon через `pg_dump`/`psql`.
- **Бэкапы**: `docker compose exec postgres pg_dump ...` по cron.
- **Обновление кода**: `git clone` бэкенда на сервер (если доступен) —
  тогда `deploy/update.sh` сам делает `git pull`; иначе используй
  `upload.ps1` повторно.
