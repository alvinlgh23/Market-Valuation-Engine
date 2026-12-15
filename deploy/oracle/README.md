# CHAINSTOX on the Oracle server (behind Cloudflare Tunnel)

The only host. It took over from the Mac mini on 2026-12-04, and on 2026-12-15 the Mac's hosting setup was removed:
every update is deployed here. Server: Ubuntu 24.04 arm64, 2 CPU, 11 GB RAM, `ubuntu@161.118.250.63`.
No ports are open to the internet: `cloudflared` on the server connects out to Cloudflare, which serves
chainstox.alvin-lim.com. The app listens on `127.0.0.1:3100` only. The compose file is
`deploy/oracle/docker-compose.yml`: the app and the refresh cron container.

## Layout on the server

```
~/chainstox/
  .env                  keys (mode 600, never in git, never sent by deploy.sh)
  docker-compose.yml    copied from deploy/oracle on every deploy
  src/                  the code, sent by deploy.sh
  state/                cache, data/history, settings (owned by uid 1001, the app's user)
  backups/              weekly state backups, Sundays 23:00, the four newest kept
  groups/, groups-venv/ the business-grouping job (root cron, every three hours)
```

## First time

1. From the Mac: `scp -i ~/.ssh/chainstox-oracle.key deploy/oracle/setup.sh ubuntu@161.118.250.63:` and run
   `bash setup.sh` on the server (Docker, cloudflared, cron, folders, backups).
2. Copy the keys to `~/chainstox/.env` on the server (see `.env.example`) and `chmod 600 ~/chainstox/.env`.
3. From the main checkout on the Mac: `deploy/oracle/deploy.sh` (code, build, start). For existing data, restore a
   state backup into `~/chainstox/state` first.
4. On the server: `bash ~/chainstox/src/deploy/oracle/groups-install.sh`.
5. Check on the server: `curl -s http://127.0.0.1:3100/api/owner`.
6. Tunnel: `sudo cloudflared service install <tunnel token>` (the owner types it). Run exactly one connector for
   this tunnel: a second one, anywhere, gets a share of the traffic and returns 502s when it has no app behind it.
   That happened from 2026-12-07 to 2026-12-15, when the Mac's connector came back on each reboot.

## Every deploy

Automatic: every push to `main` runs `.github/workflows/deploy-oracle.yml` (also **Run workflow** in the
Actions tab). Changes only to `Automation/`, `On-chain-analysis/`, `Crypto_Treasury_Company/`, `ml/`, or `.md`
files skip it. By hand, from any clone with the SSH key:

```
deploy/oracle/deploy.sh
```

It sends the code (keys, saved data, `.git`, build output excluded), builds on the server, refreshes the grouping
job's files and restarts. The state on the server is never overwritten.

## Keys (Bitwarden Secrets Manager)

`~/chainstox/.env` is rebuilt from the Bitwarden project `valuation-engine` on every deploy by
`env-from-bws.sh`, when `~/chainstox/.bws-token` exists. Without that file the server's `.env` is left as it is.
The script refuses to write if the current `.env` has a key Bitwarden lacks, and lists the key names.

One-time switch, on the server (the script is copied to `~/chainstox/` by any deploy after this change):

1. In Bitwarden, create a machine account `oracle-prod` with **read** access to `valuation-engine` only, and an
   access token for it.
2. Save the token without it reaching shell history:
   `install -m 600 /dev/null ~/chainstox/.bws-token && nano ~/chainstox/.bws-token` (paste, save).
3. `bash ~/chainstox/env-from-bws.sh --check` lists any keys in `.env` that Bitwarden does not have yet. Add them
   in the web app (project `valuation-engine`) and run it again until it passes.
4. Deploy. The old file is kept as `~/chainstox/.env.before-bws`; delete it once the site works.

To change a key: edit it in Bitwarden, then redeploy (or run `env-from-bws.sh` and `docker compose up -d`).

## Rollback

Before a risky deploy, on the server: `docker tag chainstox:latest chainstox:before-<name>`. To go back:
`docker tag chainstox:before-<name> chainstox:latest && cd ~/chainstox && docker compose up -d`.

## Logs

- app: `docker logs --tail 100 chainstox-app-1`
- refresh cron: `docker logs --tail 50 chainstox-refresh-1`
- grouping job: `tail ~/chainstox/groups/groups.log`
- tunnel: `sudo journalctl -u cloudflared -n 50`
