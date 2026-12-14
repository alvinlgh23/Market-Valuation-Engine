#!/usr/bin/env bash
# One-time setup of a fresh Oracle Cloud Always Free Ubuntu server (Ampere A1, arm64) for CHAINSTOX.
# Run on the server:  bash server-setup.sh
# It installs Docker, opens ports 80/443 in the server's own firewall, creates ~/chainstox and adds three cron jobs
# (weekday refresh, weekly backup, on-chain facts every day). The Oracle "security list" must also allow 80/443 - see deploy/LAUNCH.md.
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

# Oracle's Ubuntu images ship iptables rules that block everything but SSH.
# The check uses the same match as the inserted rule, so rerunning this script adds nothing.
if ! sudo iptables -C INPUT -m state --state NEW -p tcp --dport 80 -j ACCEPT 2>/dev/null; then
  sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
  sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
  sudo apt-get install -y iptables-persistent
  sudo netfilter-persistent save
fi

mkdir -p "$APP/state/cache" "$APP/state/data/history" "$APP/state/settings" "$APP/state/caddy-data" "$APP/state/caddy-config" "$APP/backups"
sudo chown -R 1001:1001 "$APP/state/cache" "$APP/state/data" "$APP/state/settings"   # the app runs as uid 1001 inside the container

if [ ! -f "$APP/.env" ]; then
  echo "Create $APP/.env from deploy/env.example before the first start (the deploy script copies the template)."
fi

# Cron: daily refresh on weekdays at 22:00 UTC (06:00 Singapore, after the US close); weekly backup on Sundays.
CRON_REFRESH='0 22 * * 1-5 cd $HOME/chainstox && curl -fsS -m 60 -H "x-chainstox-key: $(grep ^CHAINSTOX_OWNER_KEY= .env | cut -d= -f2-)" "http://127.0.0.1:3000/api/research?action=daily-refresh&start=1" >> $HOME/chainstox/backups/refresh.log 2>&1'
CRON_BACKUP='0 23 * * 0 cd $HOME/chainstox && sudo tar -czf backups/state-$(date +\%F).tgz --exclude=state/caddy-data state && ls -1t backups/state-*.tgz | tail -n +5 | xargs -r rm --'
# On-chain facts every day incl. weekends (Bitcoin dominance is recorded once per date and cannot be backfilled).
CRON_ONCHAIN='30 12 * * * cd $HOME/chainstox && curl -fsS -m 330 -H "x-chainstox-key: $(grep ^CHAINSTOX_OWNER_KEY= .env | cut -d= -f2-)" "http://127.0.0.1:3000/api/research?action=onchain-refresh" >> $HOME/chainstox/backups/refresh.log 2>&1'
( crontab -l 2>/dev/null | grep -v 'chainstox' ; echo "$CRON_REFRESH" ; echo "$CRON_BACKUP" ; echo "$CRON_ONCHAIN" ) | crontab -

echo "Server ready. Log out and back in once (Docker group), then run deploy/deploy.sh from the Mac."
