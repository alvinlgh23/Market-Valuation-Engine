#!/usr/bin/env bash
# Business-grouping job on the Oracle server (the Mac's launchd job, mock v3, moved 2026-12-04).
# Run on the server after a deploy:  bash ~/chainstox/src/deploy/oracle/groups-install.sh
# A separate Python environment (about 1-2 GB, never in the app image) and a root cron job every three hours. Root,
# because it writes into ~/chainstox/state/settings, which belongs to the app's uid 1001.
set -euo pipefail
APP="$HOME/chainstox"
SRC="$APP/src"
mkdir -p "$APP/groups"
[ -x "$APP/groups-venv/bin/python" ] || python3 -m venv "$APP/groups-venv"
# CPU-only torch wheels for arm64 Linux; the rest pinned in the Mac job's requirements.
"$APP/groups-venv/bin/pip" install -q --index-url https://download.pytorch.org/whl/cpu "$(grep '^torch==' "$SRC/deploy/local/groups/requirements.txt")"
"$APP/groups-venv/bin/pip" install -q -r "$SRC/deploy/local/groups/requirements.txt"
cp "$SRC/engine/business_groups.py" "$SRC/data/business_groups.json" "$SRC/deploy/oracle/groups-job.sh" "$APP/groups/"
chmod +x "$APP/groups/groups-job.sh"
LINE="0 */3 * * * CHAINSTOX_DIR=$APP /bin/bash $APP/groups/groups-job.sh"
{ sudo crontab -l 2>/dev/null | grep -v 'groups-job.sh' || true; echo "$LINE"; } | sudo crontab -
echo "Installed. Running once now…"
sudo CHAINSTOX_DIR="$APP" /bin/bash "$APP/groups/groups-job.sh"
tail -5 "$APP/groups/groups.log" 2>/dev/null || true
