#!/usr/bin/env bash
# The business-grouping job on the Oracle server (same work as deploy/local/groups/job.sh on the Mac): groups only
# companies in the live watchlist or saved research that have no business group yet, into
# state/settings/business_groups_added.json, which the app reads without a deploy. Root cron, every three hours.
set -uo pipefail
APP="${CHAINSTOX_DIR:-/home/ubuntu/chainstox}"
G="$APP/groups"
LOG="$G/groups.log"
[ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 1000000 ] && mv "$LOG" "$LOG.1"
"$APP/groups-venv/bin/python" -B "$G/business_groups.py" add \
  --state-dir "$APP/state" \
  --base "$G/business_groups.json" \
  --status-command "docker exec chainstox-app-1 python3 -B /app/engine/daily_refresh.py --status" >> "$LOG" 2>&1
chown -R 1001:1001 "$APP/state/settings"
