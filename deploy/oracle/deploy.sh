#!/usr/bin/env bash
# Ship CHAINSTOX from the Mac to the Oracle server behind Cloudflare Tunnel, and build it there (2026-12-04).
#   deploy/oracle/deploy.sh                 send the code, build on the server, restart
#   deploy/oracle/deploy.sh --seed-live     also copy the live state from the Mac stack (~/chainstox-local/state)
# Run it from the owner's main checkout: the nested engine repos (Compass, KOSPI, NEER) are complete only there.
# The server uses the same compose file as the Mac stack (app on 127.0.0.1:3100 for cloudflared, refresh cron).
set -euo pipefail
TARGET="${CHAINSTOX_SERVER:-ubuntu@161.118.250.63}"
KEY="${CHAINSTOX_SSH_KEY:-$HOME/.ssh/chainstox-oracle.key}"
SRC="${CHAINSTOX_SRC:-$(cd "$(dirname "$0")/../.." && pwd)}"
LIVE="${CHAINSTOX_LOCAL_DIR:-$HOME/chainstox-local}"
SSH=(ssh -i "$KEY" -o ConnectTimeout=20)
RSH="ssh -i $KEY -o ConnectTimeout=20"
cd "$SRC"
for d in Centralbank-Compass/central-bank-compass KOSPI NEER; do
  [ -n "$(ls -A "$d" 2>/dev/null)" ] || { echo "$d is empty here: run this from the main checkout (CHAINSTOX_SRC)."; exit 1; }
done

echo "0/4 Compose file…"
"${SSH[@]}" "$TARGET" 'mkdir -p ~/chainstox/src'
rsync -az -e "$RSH" deploy/local/docker-compose.yml "$TARGET:~/chainstox/docker-compose.yml"
"${SSH[@]}" "$TARGET" 'test -f ~/chainstox/.env' || { echo "~/chainstox/.env is missing on the server: copy it first (see deploy/oracle/README.md)."; exit 1; }

echo "1/4 Sending source code (keys, saved data and build output excluded)…"
rsync -az --delete --stats -e "$RSH" \
  --include '.env.example' --exclude '.env' --exclude '.env.*' \
  --exclude '.git' --exclude '.git/' --exclude '.venv/' --exclude '__pycache__/' --exclude '.pytest_cache/' --exclude '.DS_Store' \
  --exclude '/.cache/' --exclude '/.claude/' --exclude '/data/history/' --exclude '/data/watchlist.json' --exclude '/ml/' --exclude '/models/' \
  --exclude '/frontend/node_modules/' --exclude '/frontend/.next/' --exclude '/frontend/artifacts/' --exclude '/frontend/tsconfig.tsbuildinfo' \
  --exclude '*.docx' --exclude 'CHAINSTOX_WHITEPAPER*' \
  --exclude '/Automation/' --exclude '/Crypto_Treasury_Company/' --exclude '/On-chain-analysis/' \
  --exclude '.tokens/' --exclude '*token.json' --exclude 'node_modules/' --exclude '.idea/' \
  ./ "$TARGET:~/chainstox/src/" | grep -E "Number of regular files transferred|Total transferred file size" || true

echo "2/4 Building the image on the server (first time about 15 minutes)…"
"${SSH[@]}" "$TARGET" 'cd ~/chainstox/src && docker build -q -t chainstox:latest . >/dev/null && echo built'

if [ "${1:-}" = "--seed-live" ]; then
  echo "Copying the live state from $LIVE/state…"
  "${SSH[@]}" "$TARGET" 'sudo chown -R $USER ~/chainstox/state'
  rsync -az --delete --stats -e "$RSH" --exclude backups/ "$LIVE/state/" "$TARGET:~/chainstox/state/" | grep -E "Total transferred file size" || true
  "${SSH[@]}" "$TARGET" 'sudo chown -R 1001:1001 ~/chainstox/state'
fi

# The grouping job's rules file follows the code, as deploy/local/run.sh does on the Mac.
"${SSH[@]}" "$TARGET" 'if [ -d ~/chainstox/groups ]; then cp ~/chainstox/src/engine/business_groups.py ~/chainstox/src/data/business_groups.json ~/chainstox/src/deploy/oracle/groups-job.sh ~/chainstox/groups/; fi'

echo "3/4 Starting…"
"${SSH[@]}" "$TARGET" 'cd ~/chainstox && docker compose up -d && docker image prune -f >/dev/null && docker compose ps'
echo "4/4 Done. On the server: curl -s http://127.0.0.1:3100/api/owner"
