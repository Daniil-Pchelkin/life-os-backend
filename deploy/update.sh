#!/usr/bin/env bash
# Обновление на VPS: подтянуть код (если каталог — git-клон) и пересобрать.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"
if [ -d .git ]; then
  git pull --ff-only
fi
docker compose up -d --build
echo
docker compose ps
sleep 3
docker compose logs --tail=30 api caddy || true
