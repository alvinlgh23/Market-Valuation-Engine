#!/usr/bin/env bash
# The Mac-side grouping job (owner-approved 2026-12-01, mock v3). launchd runs this every three hours.
# It groups only companies in the live watchlist or saved research that have no business group yet, and writes
# them to ~/chainstox-local/state/settings/business_groups_added.json, which the live app reads without a deploy.
# It skips the daily update window and any running refresh; with nothing missing it exits without loading the model.
set -uo pipefail
APP="${CHAINSTOX_LOCAL_DIR:-$HOME/chainstox-local}"
G="$APP/groups"
export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
LOG="$G/groups.log"
[ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 1000000 ] && mv "$LOG" "$LOG.1"
"$APP/groups-venv/bin/python" -B "$G/business_groups.py" add \
  --state-dir "$APP/state" \
  --base "$G/business_groups.json" \
  --status-command "docker exec chainstox-app-1 python3 -B /app/engine/daily_refresh.py --status" >> "$LOG" 2>&1
