#!/usr/bin/env bash
# Build CHAINSTOX and run it on this Mac behind Cloudflare Tunnel (see deploy/local/LOCAL.md).
#   deploy/local/run.sh           build the image from this repo and (re)start the stack
#   deploy/local/run.sh --seed    first time only: also copy the saved data (.cache, data/) into ~/chainstox-local
# The live site reads its own copy of the data, so working on the repo never changes what visitors see until rerun.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APP="${CHAINSTOX_LOCAL_DIR:-$HOME/chainstox-local}"
cd "$ROOT"

mkdir -p "$APP/state/cache" "$APP/state/data/history" "$APP/state/settings"
cp deploy/local/docker-compose.yml "$APP/docker-compose.yml"

if [ ! -f "$APP/.env" ]; then
  # First run: an env file with a fresh owner key and the AI keys copied from this repo's .env (never into git).
  {
    echo "# CHAINSTOX local hosting. Never commit this file."
    echo "CHAINSTOX_OWNER_KEY=$(openssl rand -base64 32)"
    [ -f .env ] && grep -E '^(GEMINI_API_KEY|OPENROUTER_API_KEY|GROQ_API_KEY|DATA_GO_KR_SERVICE_KEY)=' .env || true
    echo "CHAINSTOX_BUILDS_PER_HOUR=12"
    echo "CHAINSTOX_BUILDS_PER_DAY=300"
    echo "CHAINSTOX_BUILD_CONCURRENCY=2"
    echo "CHAINSTOX_READ_CONCURRENCY=4"
  } > "$APP/.env"
  chmod 600 "$APP/.env"
  echo "Created $APP/.env with a new owner key. Save the key in your password manager:"
  echo "  grep ^CHAINSTOX_OWNER_KEY= $APP/.env"
fi
pgrep -q cloudflared || echo "Note: cloudflared is not running on this Mac, so the public address will not answer (see LOCAL.md)."

if [ "${1:-}" = "--seed" ]; then
  echo "Copying saved data into $APP/state…"
  rsync -a --exclude backups/ .cache/ "$APP/state/cache/"
  rsync -a --exclude '*.tmp' data/history/ "$APP/state/data/history/"
  cp data/watchlist.json "$APP/state/settings/watchlist.json"
fi
# Earlier layout (whole data/ mounted): move the owner's watchlist into its own folder once.
if [ ! -f "$APP/state/settings/watchlist.json" ] && [ -f "$APP/state/data/watchlist.json" ]; then
  cp "$APP/state/data/watchlist.json" "$APP/state/settings/watchlist.json"
fi

# Mock v3: the Mac-side grouping job reads the same rules and base file as the image being deployed.
if [ -d "$APP/groups" ]; then
  cp engine/business_groups.py "$APP/groups/business_groups.py"
  cp data/business_groups.json "$APP/groups/business_groups.json"
  cp deploy/local/groups/job.sh "$APP/groups/job.sh"
else
  echo "Note: the business-grouping job is not installed (deploy/local/groups/install.sh), so new companies stay 'not grouped yet'."
fi

echo "Building the image (about 10 minutes the first time, faster after)…"
docker build -t chainstox:latest .

echo "Starting…"
docker compose -f "$APP/docker-compose.yml" --project-directory "$APP" up -d
docker image prune -f >/dev/null
docker compose -f "$APP/docker-compose.yml" --project-directory "$APP" ps
echo "Done. Local: http://127.0.0.1:3100   Public: https://chainstox.alvin-lim.com"
