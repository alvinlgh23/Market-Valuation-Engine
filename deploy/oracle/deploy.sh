#!/usr/bin/env bash
# Ship CHAINSTOX from the owner's Mac to the Oracle server behind Cloudflare Tunnel, and build it there.
# The Oracle server is the only host (2026-12-15): every update goes out with this script.
#   deploy/oracle/deploy.sh                 send the code, build on the server, restart
# Runs from any clone of the repo (the engine folders are part of it now), and from GitHub Actions on push to main.
# The compose file is deploy/oracle/docker-compose.yml (app on 127.0.0.1:3100 for cloudflared, refresh cron).
set -euo pipefail
TARGET="${CHAINSTOX_SERVER:-ubuntu@161.118.250.63}"
KEY="${CHAINSTOX_SSH_KEY:-$HOME/.ssh/chainstox-oracle.key}"
SRC="${CHAINSTOX_SRC:-$(cd "$(dirname "$0")/../.." && pwd)}"
SSH=(ssh -i "$KEY" -o ConnectTimeout=20)
RSH="ssh -i $KEY -o ConnectTimeout=20"
cd "$SRC"
for d in Centralbank-Compass/central-bank-compass KOSPI NEER; do
  [ -n "$(ls -A "$d" 2>/dev/null)" ] || { echo "$d is empty here: run this from the main checkout (CHAINSTOX_SRC)."; exit 1; }
done

echo "0/4 Compose file…"
"${SSH[@]}" "$TARGET" 'mkdir -p ~/chainstox/src'
rsync -az -e "$RSH" deploy/oracle/docker-compose.yml deploy/oracle/env-from-bws.sh "$TARGET:~/chainstox/"
# Keys come from Bitwarden when ~/chainstox/.bws-token exists; otherwise the server's .env is kept as it is.
"${SSH[@]}" "$TARGET" 'bash ~/chainstox/env-from-bws.sh'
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

# The grouping job's rules file follows the code.
"${SSH[@]}" "$TARGET" 'if [ -d ~/chainstox/groups ]; then cp ~/chainstox/src/engine/business_groups.py ~/chainstox/src/data/business_groups.json ~/chainstox/src/deploy/oracle/groups-job.sh ~/chainstox/groups/; fi'

echo "3/4 Starting…"
"${SSH[@]}" "$TARGET" 'cd ~/chainstox && docker compose up -d && docker image prune -f >/dev/null && docker compose ps'
echo "4/4 Done. On the server: curl -s http://127.0.0.1:3100/api/owner"
