#!/usr/bin/env bash
# One-time setup of the Oracle Cloud server (Ubuntu 24.04, arm64) for CHAINSTOX behind Cloudflare Tunnel (2026-12-04).
# Run on the server:  bash setup.sh
# Installs Docker and cloudflared, creates ~/chainstox and adds a weekly backup. Unlike deploy/server-setup.sh (the
# Caddy launch), it opens no ports: visitors arrive through the tunnel, which connects out from the server.
# The tunnel itself is installed by the owner with the tunnel token: sudo cloudflared service install <token>
set -euo pipefail
APP="$HOME/chainstox"

if ! command -v docker >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  sudo usermod -aG docker "$USER"
fi

if ! command -v cloudflared >/dev/null; then
  sudo mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" \
    | sudo tee /etc/apt/sources.list.d/cloudflared.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y cloudflared
fi

# Python for the business-grouping job (deploy/oracle/groups-install.sh); never in the app image.
sudo apt-get install -y python3-venv rsync cron   # Oracle's minimal image ships without cron
sudo systemctl enable --now cron

mkdir -p "$APP/src" "$APP/state/cache" "$APP/state/data/history" "$APP/state/settings" "$APP/backups"
sudo chown -R 1001:1001 "$APP/state"   # the app runs as uid 1001 inside the container

# Weekly backup of the state on Sundays; the four newest are kept.
CRON_BACKUP='0 23 * * 0 cd $HOME/chainstox && sudo tar -czf backups/state-$(date +\%F).tgz state && ls -1t backups/state-*.tgz | tail -n +5 | xargs -r rm --'
{ crontab -l 2>/dev/null | grep -v 'chainstox' || true; echo "$CRON_BACKUP"; } | crontab -   # || true: no crontab yet is fine

echo "Server ready. Docker group: the next SSH login picks it up."
