#!/usr/bin/env bash
# One-time setup of the Mac-side grouping job (mock v3): a separate Python environment (about 1 GB on disk, never
# in the app image) and a launchd job every three hours. deploy/local/run.sh keeps the job's rules file current.
#   deploy/local/groups/install.sh            install or update, then run once
#   deploy/local/groups/install.sh --remove   stop and remove the launchd job (the environment stays)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
APP="${CHAINSTOX_LOCAL_DIR:-$HOME/chainstox-local}"
LABEL="com.chainstox.business-groups"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed the grouping job. The environment is still at $APP/groups-venv."
  exit 0
fi

PYTHON="${PYTHON:-$(command -v python3.12 || command -v python3)}"
mkdir -p "$APP/groups"
if [ ! -x "$APP/groups-venv/bin/python" ]; then
  echo "Creating $APP/groups-venv with $PYTHON…"
  "$PYTHON" -m venv "$APP/groups-venv"
fi
"$APP/groups-venv/bin/pip" install -q -r "$ROOT/deploy/local/groups/requirements.txt"

cp "$ROOT/engine/business_groups.py" "$APP/groups/business_groups.py"
cp "$ROOT/data/business_groups.json" "$APP/groups/business_groups.json"
cp "$ROOT/deploy/local/groups/job.sh" "$APP/groups/job.sh"
chmod +x "$APP/groups/job.sh"

mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$APP/groups/job.sh</string></array>
  <key>StartInterval</key><integer>10800</integer>
  <key>RunAtLoad</key><true/>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$APP/groups/launchd.log</string>
  <key>StandardErrorPath</key><string>$APP/groups/launchd.log</string>
</dict>
</plist>
PLISTEOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL (every 3 hours, runs once now). Log: $APP/groups/groups.log"
