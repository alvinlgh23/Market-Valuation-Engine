#!/usr/bin/env bash
# Ship CHAINSTOX from the Mac to the Oracle server and build it there (the server has the disk space and the same
# arm64 CPU; the Mac only sends source files and needs no Docker). Nothing here changes the Mac's working files.
#   deploy/deploy.sh ubuntu@<server-ip>          send the code, build on the server, restart
#   deploy/deploy.sh ubuntu@<server-ip> --seed   also copy the Mac's saved data (.cache, data/) - first launch only
set -euo pipefail

TARGET="${1:?usage: deploy/deploy.sh ubuntu@<server-ip> [--seed]}"
SEED="${2:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ssh "$TARGET" 'mkdir -p ~/chainstox/src'
echo "0/4 Copying compose, Caddy and the env template…"
scp deploy/docker-compose.yml deploy/Caddyfile "$TARGET:~/chainstox/"
scp deploy/env.example "$TARGET:~/chainstox/env.example"
ssh "$TARGET" 'test -f ~/chainstox/.env' || { echo "Fill ~/chainstox/.env on the server first (cd ~/chainstox && cp env.example .env && nano .env), then rerun."; exit 1; }
echo "1/4 Sending source code (keys, saved data and build output excluded)…"
# Same exclusions as .dockerignore, so keys and saved data never travel with the code.
rsync -az --delete --stats \
  --include '.env.example' --exclude '.env' --exclude '.env.*' \
  --exclude '.git/' --exclude '.venv/' --exclude '__pycache__/' --exclude '.pytest_cache/' --exclude '.DS_Store' \
  --exclude '/.cache/' --exclude '/data/history/' --exclude '/data/watchlist.json' \
  --exclude '/frontend/node_modules/' --exclude '/frontend/.next/' --exclude '/frontend/artifacts/' --exclude '/frontend/tsconfig.tsbuildinfo' \
  --exclude '*.docx' --exclude 'CHAINSTOX_WHITEPAPER*' --exclude '/tests/' \
  ./ "$TARGET:~/chainstox/src/" | grep -E "Number of regular files transferred|Total transferred file size" || true

echo "2/4 Building the image on the server (first time about 10 minutes)…"
ssh "$TARGET" 'cd ~/chainstox/src && docker build -t chainstox:latest .'

if [ "$SEED" = "--seed" ]; then
  echo "Seeding saved data from this Mac (first launch)…"
  ssh "$TARGET" 'mkdir -p ~/chainstox/state/data/history ~/chainstox/state/settings && sudo chown -R $USER ~/chainstox/state/cache ~/chainstox/state/data ~/chainstox/state/settings'
  rsync -az --stats --exclude backups/ .cache/ "$TARGET:~/chainstox/state/cache/" | grep -E "Total transferred file size" || true
  rsync -az --stats --exclude '*.tmp' data/history/ "$TARGET:~/chainstox/state/data/history/" | grep -E "Total transferred file size" || true
  rsync -az data/watchlist.json "$TARGET:~/chainstox/state/settings/watchlist.json"
  ssh "$TARGET" 'sudo chown -R 1001:1001 ~/chainstox/state/cache ~/chainstox/state/data ~/chainstox/state/settings'
fi

echo "3/4 Starting…"
ssh "$TARGET" 'cd ~/chainstox && docker compose up -d && docker image prune -f >/dev/null && docker compose ps'
DOMAIN="$(ssh "$TARGET" "grep ^CHAINSTOX_DOMAIN= ~/chainstox/.env | cut -d= -f2-")"
echo "4/4 Done. Open https://$DOMAIN"
