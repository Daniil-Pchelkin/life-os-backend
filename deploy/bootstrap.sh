#!/usr/bin/env bash
# Первичная установка Synapse API + бот на чистый Ubuntu 22.04/24.04 (Hetzner/Aeza).
# Запускать от root из корня репозитория бэкенда:
#   bash deploy/bootstrap.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Запусти от root: sudo bash deploy/bootstrap.sh"
  exit 1
fi

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

# 1. Docker + compose plugin
if ! command -v docker >/dev/null 2>&1; then
  echo ">>> Ставлю Docker..."
  apt-get update
  apt-get install -y ca-certificates curl
  curl -fsSL https://get.docker.com | sh
fi
if ! docker compose version >/dev/null 2>&1; then
  echo ">>> Ставлю docker compose plugin..."
  apt-get update
  apt-get install -y docker-compose-plugin
fi
systemctl enable --now docker

# 2. Файрвол: SSH, HTTP, HTTPS
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp  >/dev/null || true
  ufw allow 80/tcp  >/dev/null || true
  ufw allow 443/tcp >/dev/null || true
  ufw allow 443/udp >/dev/null || true
  yes | ufw enable  >/dev/null 2>&1 || true
fi

# 3. Проверить .env
if [ ! -f .env ]; then
  echo "НЕТ .env: скопируй deploy/env.vps.example в .env и заполни BOT_TOKEN, DATABASE_URL, DOMAIN и адреса"
  exit 1
fi
set -a
. ./.env
set +a
: "${DOMAIN:?DOMAIN не задан в .env}"
: "${PUBLIC_BASE_URL:?PUBLIC_BASE_URL не задан в .env}"
: "${BOT_TOKEN:?BOT_TOKEN не задан в .env}"
: "${DATABASE_URL:?DATABASE_URL не задан в .env}"

# 4. Сборка и запуск
echo ">>> docker compose up -d --build"
docker compose up -d --build

# 5. Дождаться health API
echo ">>> Жду health API..."
ok=0
for i in $(seq 1 45); do
  if docker compose exec -T api curl -fsS http://127.0.0.1:8000/health >/dev/null 2>&1; then
    ok=1
    echo "API поднялся"
    break
  fi
  sleep 2
done
if [ "$ok" -ne 1 ]; then
  echo "API не ответил за 90 секунд — смотри логи: docker compose logs --tail=100 api caddy"
  docker compose ps
  exit 1
fi

echo
echo "=== Готово ==="
echo "docker compose ps"
echo "docker compose logs -f caddy api"
echo "curl -fsS https://${DOMAIN}/health"
echo "curl -fsS https://${DOMAIN}/api/app/version"
