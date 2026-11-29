# CHAINSTOX 上线步骤（Oracle Cloud Always Free）

一台免费 ARM 服务器跑整个网站：网页 + Python 引擎 + 每日刷新。Caddy 自动申请 HTTPS 证书。
部署脚本从你的 Mac 把源代码（约 14 MB，不含任何 key 和已存数据）发到服务器，镜像在服务器上构建。Mac 不需要 Docker，也不占 Mac 的硬盘。

## 一、你需要自己做的（AI 不能代办）

1. **注册 Oracle Cloud**（cloud.oracle.com）。需要信用卡验证身份；只用 Always Free 资源不会扣费。Home region 建议选 Singapore 或 Tokyo（选了不能改）。
2. **建服务器**：Compute → Instances → Create
   - Image：Ubuntu 24.04（Canonical）
   - Shape：Ampere → `VM.Standard.A1.Flex`，4 OCPU、24 GB 内存（都在免费额度内）
   - 上传你 Mac 的 SSH 公钥（`~/.ssh/id_ed25519.pub`；没有就先运行 `ssh-keygen -t ed25519`）
   - 记下 Public IP
   - 如果提示 "Out of capacity"，换个 Availability Domain 或过几小时再试。
3. **开放端口**：Networking → Virtual Cloud Networks → 你的 VCN → Security Lists → Default → Add Ingress Rules：
   来源 `0.0.0.0/0`，TCP，目标端口 `80` 和 `443` 各一条。
4. **生成 owner key**（在 Mac 上）：`openssl rand -base64 32`，自己保存好（密码管理器）。

## 二、服务器初始化（一次）

```bash
scp deploy/server-setup.sh ubuntu@<IP>:~
```

```bash
ssh ubuntu@<IP> 'bash server-setup.sh'
```

然后在服务器上填好环境变量：

```bash
ssh ubuntu@<IP>
```

```bash
cd ~/chainstox && cp env.example .env && nano .env
```

- `CHAINSTOX_DOMAIN`：还没有域名就用 `<IP 用横线>.sslip.io`，例如 `140-238-1-2.sslip.io`（免费，可直接拿 HTTPS 证书）
- `CHAINSTOX_OWNER_KEY`：第一步生成的 key
- AI key（GEMINI/OPENROUTER/GROQ）：可选，从你 Mac 的 `.env` 手动抄过去

（`env.example` 由部署脚本上传：第一次运行时如果服务器上还没有 `.env`，脚本会在构建前停下，提示你先填好再重跑。）

## 三、第一次部署（在 Mac 上，项目根目录）

```bash
deploy/deploy.sh ubuntu@<IP> --seed
```

第一次在服务器上构建约 10 分钟。`--seed` 把 Mac 上已存的数据（`.cache` 约 400 MB、`data/`）复制到服务器，只在第一次用。之后更新只要：

```bash
deploy/deploy.sh ubuntu@<IP>
```

## 四、上线前检查

- [ ] `https://<域名>` 能打开，浏览器显示锁（HTTPS）
- [ ] 打开 `https://<域名>/owner`，用 owner key 登录，看到 "Signed in"
- [ ] 不登录时（无痕窗口）：改自选股、点 Refresh 会提示 "Only the site owner can…"
- [ ] Today、Markets、板块页、世界地图、一家公司页、估值页、PDF 报告都能打开
- [ ] 打开一家没存过的公司（如 GE），约 20–30 秒生成
- [ ] 第二天早上（新加坡 06:00 后）Today 的数据日期更新了（每日刷新 cron）
- [ ] 服务器上 `docker compose logs --tail 50 app` 没有报错

## 五、日常

| 做什么 | 命令 |
|---|---|
| 更新网站 | `deploy/deploy.sh ubuntu@<IP>` |
| 看日志 | `ssh ubuntu@<IP> 'cd ~/chainstox && docker compose logs --tail 100 app'` |
| 重启 | `ssh ubuntu@<IP> 'cd ~/chainstox && docker compose restart app'` |
| 备份下载到 Mac | `scp 'ubuntu@<IP>:~/chainstox/backups/state-*.tgz' ~/Downloads/` |

- **每日刷新**：工作日 UTC 22:00（新加坡 06:00，美股收盘后）由服务器 cron 调用，带 owner key。
- **备份**：每周日 UTC 23:00 打包 `state/`，保留最近 4 份。
- **访客限制**（可在 `.env` 改）：每位访客每小时最多 12 次新分析，全站每天 300 次；同时最多 2 个新分析、4 个读取。已保存的页面不受限。

## 六、安全

- 仓库是公开的：`.env` 和任何 key 都不进 git，也不进镜像（`.dockerignore` 排除）。
- 应用端口 3000 只对服务器本机开放；外网只经过 Caddy 的 80/443。
- owner key 泄露时：改 `.env` 里的 key，`docker compose up -d` 重启，旧的登录 cookie 立即失效。
