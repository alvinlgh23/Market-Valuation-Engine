# CHAINSTOX on the Oracle server (behind Cloudflare Tunnel)

Moved from the Mac mini on 2026-12-04. Server: Ubuntu 24.04 arm64, 2 CPU, 11 GB RAM, `ubuntu@161.118.250.63`.
No ports are open to the internet: `cloudflared` on the server connects out to Cloudflare, which serves
chainstox.alvin-lim.com. The app listens on `127.0.0.1:3100` only. The compose file is the same as on the Mac
(`deploy/local/docker-compose.yml`): the app and the refresh cron container.

## Layout on the server

```
~/chainstox/
  .env                  keys (mode 600, never in git, never sent by deploy.sh)
  docker-compose.yml    copied from deploy/local on every deploy
  src/                  the code, sent by deploy.sh
  state/                cache, data/history, settings (owned by uid 1001, the app's user)
  backups/              weekly state backups, Sundays 23:00, the four newest kept
  groups/, groups-venv/ the business-grouping job (root cron, every three hours)
```

## First time

1. From the Mac: `scp -i ~/.ssh/chainstox-oracle.key deploy/oracle/setup.sh ubuntu@161.118.250.63:` and run
   `bash setup.sh` on the server (Docker, cloudflared, cron, folders, backups).
2. Copy the keys: `scp -i ~/.ssh/chainstox-oracle.key ~/chainstox-local/.env ubuntu@161.118.250.63:chainstox/.env`
   and `chmod 600 ~/chainstox/.env` on the server.
3. From the main checkout on the Mac: `deploy/oracle/deploy.sh --seed-live` (code, build, the Mac's live state, start).
4. On the server: `bash ~/chainstox/src/deploy/oracle/groups-install.sh`.
5. Check on the server: `curl -s http://127.0.0.1:3100/api/owner`.
6. Move the tunnel (only one connector at a time, or traffic splits between the two):
   - server: `sudo cloudflared service install <tunnel token>` (the owner types it)
   - Mac: `sudo launchctl unload /Library/LaunchDaemons/com.cloudflare.cloudflared.plist`,
     then `cd ~/chainstox-local && docker compose down`, then `deploy/local/groups/install.sh --remove`.

## Every deploy

From the main checkout on the Mac (the nested engine repos are complete only there):

```
deploy/oracle/deploy.sh
```

It sends the code (keys, saved data, `.git`, build output excluded), builds on the server, refreshes the grouping
job's files and restarts. The state on the server is never overwritten unless `--seed-live` is given.

## Rollback

Before a risky deploy, on the server: `docker tag chainstox:latest chainstox:before-<name>`. To go back:
`docker tag chainstox:before-<name> chainstox:latest && cd ~/chainstox && docker compose up -d`.

To go back to the Mac entirely: stop the server's connector (`sudo systemctl stop cloudflared`), copy
`~/chainstox/state` back to `~/chainstox-local/state`, then on the Mac `docker compose up -d` in
`~/chainstox-local` and load the cloudflared daemon again.

## Logs

- app: `docker logs --tail 100 chainstox-app-1`
- refresh cron: `docker logs --tail 50 chainstox-refresh-1`
- grouping job: `tail ~/chainstox/groups/groups.log`
- tunnel: `sudo journalctl -u cloudflared -n 50`
