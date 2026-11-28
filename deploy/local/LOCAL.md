# CHAINSTOX 本地上线（Mac + Cloudflare Tunnel）

网站跑在这台 Mac 的 OrbStack 里，访客经 Cloudflare Tunnel 访问 `https://chainstox.alvin-lim.com`。
不用开路由器端口，家里的 IP 不公开，HTTPS 由 Cloudflare 提供。镜像和 Oracle 方案（`deploy/LAUNCH.md`）是同一个，以后迁移只换门口。

## 一、一次性准备（你自己做）

1. **OrbStack 内存**：OrbStack → Settings → System → Memory limit 调到最大 **6 GB**（网站容器上限 4 GB）。
2. **Tunnel**：cloudflared 用 Homebrew 装成 Mac 的系统服务（`sudo cloudflared service install <token>`，已完成）。
   在 Cloudflare 控制台 → Zero Trust → Networks → Tunnels → 你的 tunnel → Public Hostname → Add：
   Subdomain `chainstox`，Domain `alvin-lim.com`，Service `HTTP` → `localhost:3100`。
   这个 tunnel 只加这一条路由，不要把 Vaultwarden、Immich 等其他服务挂上来。
3. **Mac mini 长期开机**（系统设置 → 能源）：
   - 「显示器关闭时防止自动进入睡眠」打开；
   - 「断电后自动启动」打开（停电恢复后自己开机）；
   - OrbStack → Settings → 勾选 Start at login；容器都是 `restart: unless-stopped`，OrbStack 一起来网站就起来。
   - 注意：开了 FileVault 的话，重启后要先在 Mac 上输入一次密码登录，OrbStack 才会启动。macOS 自动更新建议设为「仅下载、手动安装」，避免半夜重启。

## 二、第一次启动（项目根目录）

```bash
deploy/local/run.sh --seed
```

第一次会在 `~/chainstox-local/.env` 生成 owner key。owner key 用 `grep ^CHAINSTOX_OWNER_KEY= ~/chainstox-local/.env` 查看，存进 Vaultwarden。

## 三、上线检查

- [ ] `https://chainstox.alvin-lim.com` 能打开
- [ ] `/owner` 用 owner key 登录成功；无痕窗口里改自选股会提示 "Only the site owner can…"
- [ ] Today、Markets、板块、世界地图、公司页、估值页、PDF 能打开；新公司（如 GE）约 20–30 秒生成
- [ ] 第二天早上 06:00（新加坡）后 Today 的数据日期更新
- [ ] landing page 加链接到 `https://chainstox.alvin-lim.com`

## 四、日常

| 做什么 | 命令 |
|---|---|
| 更新网站（改完代码后） | `deploy/local/run.sh` |
| 看日志 | `docker compose -f ~/chainstox-local/docker-compose.yml logs --tail 100 app` |
| 重启 | `docker compose -f ~/chainstox-local/docker-compose.yml restart app` |
| 临时下线 | `docker compose -f ~/chainstox-local/docker-compose.yml stop app`（cloudflared 会回 502） |

- 改代码不会影响线上：线上用的是镜像和 `~/chainstox-local/state` 里的数据拷贝，重跑 `run.sh` 才更新。
- `state/` 里只有网站会写的东西：`cache`（缓存）、`data/history`（信号历史）、`settings/watchlist.json`（自选股）。`data/` 里的参考文件跟着镜像走，改了代码重跑 `run.sh` 就生效。
- 备份：`~/chainstox-local/state` 在 Time Machine 范围内即可。
- 建议在 Cloudflare 给这个子域名开 WAF 速率限制作为第二道保护（应用自己已有访客限流）。

## 五、以后迁移到服务器

1. 在服务器上按 `deploy/LAUNCH.md` 部署；
2. 把整个 `~/chainstox-local/state/`（`cache`、`data/history`、`settings`）拷到服务器 `~/chainstox/state/`；
3. 最简单：服务器上跑这份 compose，再用同一个 tunnel token 装 cloudflared（`cloudflared service install <token>`），然后停掉 Mac 上的 cloudflared 和容器。域名不变，DNS 不用改。
