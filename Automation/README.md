# Hybrid Financial + Personal Intelligence OS

Telegram AI assistant for Personal CFO delivery, Gmail summaries, market intelligence, earnings, macro/crypto signals, watchlists, daily digests, and local-only Codex/Chrome automation.

It supports two runtime modes:

- **Cloud mode** for Railway 24/7 hosting.
- **Local mode** for your MacBook, Codex CLI, Chrome diagnostics, and local Python valuation models.

No large frameworks are used. The app is Node.js ESM, the Gmail integration uses the official Google Gmail API client, and market/news layers use lightweight fetch/RSS calls.

## Commands

Cloud-safe:

- `/health`
- `/gmail` - high-signal AI inbox intelligence
- `/gmail all` - raw unread Gmail dump
- `/gmail_raw` - raw unread Gmail list
- `/gmail_status`
- `/gmail_reconnect`
- `/gmail_auth`
- `/gmail_code <code-or-url>`
- `/gmail_export_token`
- `/digest`
- `/morning` - Morning CFO Brief from your Personal CFO Engine snapshot
- `/deepbrief` - institutional deep research note
- `/jp` - Japan top 3 signals (`/jp synth`, `/jp 1`, `/jp deep`)
- `/kr` - Korea top 3 signals (`/kr synth`, `/kr 1`, `/kr deep`)
- `/sg` - Singapore top 3 signals (`/sg synth`, `/sg 1`, `/sg deep`)
- `/eu` - Europe top 3 signals (`/eu synth`, `/eu 1`, `/eu deep`)
- `/us` - United States top 3 signals (`/us synth`, `/us 1`, `/us deep`)
- `/cn` - China top 3 signals (`/cn synth`, `/cn 1`, `/cn deep`)
- `/asean` - ASEAN top 3 signals (`/asean synth`, `/asean 1`, `/asean deep`)
- `/brief`
- `/market`
- `/macro`
- `/eth`
- `/news` - short market-moving signals (`/news deep` for research note)
- `/earnings`
- `/earnings <ticker>`
- `/earnings today`
- `/earnings upcoming`
- `/watchlist`
- `/watchlist add <ticker>`
- `/watchlist remove <ticker>`
- `/watchlist brief`
- `/ask_market <question>`
- `/status`
- `/find <query>`
- `/sendfile <query>`
- `/searchcode <query>`
- `/repo [name]`
- `/logs`
- `/railwaylogs`
- `/recentfiles`
- `/openproject <name>`

Local-only:

- `/chrome`
- `/agent <task>`
- `/ask_codex <prompt>`
- `/value <ticker>`
- `/chase <ticker>`
- `/analyze <ticker>`

In cloud mode, local-only commands reply:

```text
This command is local-only. Run your Mac local agent.
```

Valuation commands may run in cloud only if `MODEL_RUNNER_MODE=cloud` and the configured model file exists.

## Required Environment

Railway cloud:

```env
TELEGRAM_BOT_TOKEN=
TELEGRAM_ALLOWED_USER_ID=
GEMINI_API_KEY=
AGENT_MODE=cloud
TELEGRAM_MODE=webhook
PUBLIC_URL=https://your-app.up.railway.app
PORT=3000
LOCAL_AGENT_URL=
LOCAL_AGENT_TOKEN=
LOCAL_AGENT_TIMEOUT_MS=12000

GEMINI_MODEL=gemini-2.5-flash
OPENAI_API_KEY=
OPENAI_MODEL=
FMP_API_KEY=
ALPHA_VANTAGE_API_KEY=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback
GMAIL_TOKEN_JSON=

DAILY_DIGEST_ENABLED=true
DAILY_DIGEST_TIME=08:00
DAILY_MARKET_DIGEST_ENABLED=true
MARKET_DIGEST_TIME=08:30
TIMEZONE=America/New_York

NEWS_RSS_FEEDS=
CATALYSTS_JSON=
ECONOMIC_CALENDAR_JSON=
MACRO_CALENDAR_JSON=
MORNING_HISTORY_PATH=.cache/morning-history.json
CFO_SNAPSHOT_PATH=/Users/alvinlim/Desktop/Startup-Insight-AI/investment-portfolio-tracker/data/exports/cfo_snapshot.json
WATCHLIST=NVDA,MSFT,AAPL,AMZN,GOOGL,META,TSLA,PLTR,MU,TSM,AMD,AVGO,CRM,SNOW,COST,DELL

MODEL_RUNNER_MODE=cloud
VALUATION_MODEL_PATH=models/valuation/runner.py
PYTHON_BIN=python3
VALUATION_TIMEOUT_MS=30000
WATCHLIST_VALUATION_ENABLED=true
```

Local Mac:

```env
TELEGRAM_BOT_TOKEN=
TELEGRAM_ALLOWED_USER_ID=
AGENT_MODE=local
TELEGRAM_MODE=polling

ENABLE_CODEX_EXEC=false
CODEX_WORKSPACE=/Users/alvinlim/Desktop/Startup-Insight-AI/Automation
CODEX_TIMEOUT_MS=120000

GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
OPENAI_API_KEY=
OPENAI_MODEL=
FMP_API_KEY=
ALPHA_VANTAGE_API_KEY=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback
GMAIL_TOKEN_JSON=
ALLOW_TOKEN_EXPORT=false
LOCAL_AGENT_TOKEN=
LOCAL_AGENT_HOST=127.0.0.1
LOCAL_AGENT_PORT=8787
LOCAL_AGENT_ROOTS=/Users/alvinlim/Desktop/Startup-Insight-AI/Automation
LOCAL_AGENT_RATE_LIMIT=40
LOCAL_AGENT_TOOL_TIMEOUT_MS=12000

MODEL_RUNNER_MODE=local
VALUATION_MODEL_PATH=models/valuation/runner.py
PYTHON_BIN=python3
VALUATION_TIMEOUT_MS=30000
```

## Personal CFO Architecture

The core product is the Personal CFO Engine, not the dashboard or Telegram bot.

```text
Data sources
  Banking accounts
  Broker accounts
  Crypto accounts
  CSV imports
        ↓
Personal CFO Engine (source of truth)
  Net worth calculation
  Cash flow analysis
  Allocation analysis
  Risk analysis
  Recommendation engine
        ↓
Output channels
  Web dashboard
  Telegram bot
  Future mobile app
  Email summary
```

`/morning`, `/portfolio`, `/cashflow`, `/risk`, and `/data` are delivery/query channels for reconciled Personal CFO data. They read the sanitized aggregate-only JSON export from `investment-portfolio-tracker`:

```text
/Users/alvinlim/Desktop/Startup-Insight-AI/investment-portfolio-tracker/data/exports/cfo_snapshot.json
```

Override the path with:

```env
CFO_SNAPSHOT_PATH=/absolute/path/to/data/exports/cfo_snapshot.json
CFO_SNAPSHOT_MAX_AGE_HOURS=36
```

The bot never calls Plaid and does not recalculate finance metrics. Missing, stale, demo, invalid, and unreconciled snapshots are reported explicitly; there is no mock financial fallback. The sanitized export excludes raw accounts, holdings, transactions, goals, provider item IDs, and credentials.

Restrict access to one Telegram user:

```env
TELEGRAM_ALLOWED_USER_ID=123456789
```

Only `TELEGRAM_ALLOWED_USER_ID` grants access. CFO messages are deterministic and do not send snapshot data to an AI provider.

When the sanitized snapshot is missing or stale, every CFO command returns:

```text
Local CFO is offline or snapshot is stale. Start Personal CFO on your Mac first.
```

The bot must run on the same Mac as Personal CFO. If the Mac is powered off,
the local polling process cannot receive commands and Telegram will show no
response; no cloud service receives the real snapshot.
When `AGENT_MODE` is not `local`, the CFO adapter returns the offline message
without reading `CFO_SNAPSHOT_PATH`.

Market/news functionality remains available through `/news`, `/market`, `/macro`, `/eth`, and `/deepbrief`.

## Local Run

```sh
cd /Users/alvinlim/Documents/Automation
npm install
AGENT_MODE=local TELEGRAM_MODE=polling npm start
```

## Local Mac Agent

The Local Mac agent is a secure deterministic tool server. It is not remote desktop software and does not expose arbitrary shell execution.

It supports only predefined tools:

- file/folder search inside `LOCAL_AGENT_ROOTS`
- safe file sending with size limits
- code keyword search
- git status/recent commits using fixed `git` arguments
- recent log snippets
- recently modified files
- project folder discovery

Start it on your Mac:

```sh
LOCAL_AGENT_TOKEN=<long-random-token> \
LOCAL_AGENT_ROOTS=/Users/alvinlim/Desktop/Startup-Insight-AI/Automation \
npm run local-agent
```

By default it binds to `127.0.0.1:8787`. Do not expose it directly to the public internet. If Railway needs to reach it while you are outside, put it behind a private/zero-trust tunnel and set Railway:

```env
LOCAL_AGENT_URL=https://your-private-agent-url
LOCAL_AGENT_TOKEN=<same-long-random-token>
```

Security defaults:

- Telegram allowlist remains required.
- Local agent requires bearer-token auth.
- Tools are allowlisted; arbitrary terminal commands are not supported.
- File access is restricted to `LOCAL_AGENT_ROOTS`.
- Requests are rate-limited, timed out, and action-logged.

Then test:

```text
/health
/gmail
/gmail all
/gmail_raw
/gmail_status
/digest
/market
/news
/news deep
/jp
/jp synth
/jp deep
/jp 1
/kr
/sg
/eu
/us
/cn
/asean
/earnings
/watchlist brief
/morning
/deepbrief
/chrome
```

Regional commands are mobile-first by default: max 3 signal-weighted items with source attribution, source credibility, one AI insight, and a signal score. They do not include synthesis by default. Use `/jp synth` for regional narrative synthesis, `/jp 1` to expand a single item, or `/jp deep` for the longer institutional report.

## Railway Cloud Run

1. Push this repo to GitHub.
2. Create a Railway project from the GitHub repo.
3. Add the Railway environment variables above.
4. Set:

   ```env
   AGENT_MODE=cloud
   TELEGRAM_MODE=webhook
   PUBLIC_URL=https://your-app.up.railway.app
   ```

5. Deploy.
6. On startup, the app calls Telegram `setWebhook` for:

   ```text
   ${PUBLIC_URL}/telegram/webhook
   ```

7. Check:

   ```text
   GET /health
   ```

Telegram test commands:

```text
/health
/gmail
/digest
/market
/news
/earnings
/watchlist brief
/morning
/deepbrief
```

## Gmail OAuth

This project uses the official Gmail API with read-only scope:

```text
https://www.googleapis.com/auth/gmail.readonly
```

Google Cloud setup:

1. Open Google Cloud Console.
2. Create or select a project.
3. Enable **Gmail API**.
4. Configure the OAuth consent screen.
5. Add yourself as a test user if the app is in testing mode.
6. Create OAuth credentials.
7. Add authorized redirect URI:

   ```text
   http://localhost:3000/oauth2callback
   ```

8. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in `.env`.
9. Start local mode and send:

   ```text
   /gmail_auth
   ```

10. Open the link, approve access, and send back:

   ```text
   /gmail_code <code-or-full-redirect-url>
   ```

## Railway Gmail Setup

Railway containers are stateless, so Gmail uses `GMAIL_TOKEN_JSON` from environment variables instead of `gmail-token.json`.

Token loading priority:

1. `GMAIL_TOKEN_JSON` environment variable.
2. Gmail disabled gracefully with a friendly Telegram message.

If Gmail is disabled in cloud mode, `/morning` and `/digest` show:

```text
Gmail not connected in cloud. Run /gmail_auth or configure GMAIL_TOKEN_JSON.
```

To create the Railway token JSON, first make Gmail work locally, then:

1. Set:

   ```env
   ALLOW_TOKEN_EXPORT=true
   ```

2. Restart local bot.
3. Send:

   ```text
   /gmail_export_token
   ```

4. Copy the compact JSON into Railway variable:

   ```env
   GMAIL_TOKEN_JSON=<copied-json>
   ```

5. Set `ALLOW_TOKEN_EXPORT=false` locally and restart.

Add these Railway variables for Gmail:

```env
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback
GMAIL_TOKEN_JSON=<copied-json>
```

You can also reconnect from Railway:

1. Send `/gmail_reconnect`.
2. Open the OAuth link and approve read-only Gmail access.
3. Send `/gmail_code <code-or-full-url>`.
4. Copy the returned `GMAIL_TOKEN_JSON` value into Railway Variables.
5. Redeploy.

When `/gmail_code` succeeds, the app prints `GMAIL_TOKEN_JSON=...` to the Railway/local console and returns it in Telegram so you can copy it into Railway Variables. Do not share deployment logs from that run. `.env`, `.tokens/`, and token JSON files are ignored by git.

## Valuation Model Integration

The deployable valuation model lives here:

```text
models/
  valuation/
    model.py
    runner.py
    requirements.txt
    README.md
```

If you already have a Market Valuation Engine file named `model.py` or `Valuation_model.py`, copy it into:

```text
models/valuation/model.py
```

Keep the CLI contract if possible:

```sh
python3 models/valuation/model.py --ticker PLTR --mode value
python3 models/valuation/model.py --ticker PLTR --mode chase
python3 models/valuation/model.py --ticker PLTR --mode full
```

If your existing model does not support that clean CLI, `models/valuation/runner.py` tries the modern CLI first, then falls back to calling the model with just the ticker. For best output quality, update your Python model to print JSON fields such as `current_price`, `fair_value_estimate`, `upside_downside_pct`, `momentum_3m_pct`, `price_vs_200ma_pct`, and `warning_level`.

Set:

```env
MODEL_RUNNER_MODE=local
VALUATION_MODEL_PATH=models/valuation/runner.py
PYTHON_BIN=python3
VALUATION_TIMEOUT_MS=30000
```

Commands:

```text
/value NVDA
/chase NVDA
/analyze NVDA
```

Railway variables:

Required:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_ALLOWED_USER_ID`
- `GEMINI_API_KEY`

Optional:

- `OPENAI_API_KEY`
- `GEMINI_MODEL` (defaults to `gemini-2.5-flash`)
- `OPENAI_MODEL`
- `FMP_API_KEY` for structured earnings calendar and estimates
- `ALPHA_VANTAGE_API_KEY` for historical reported EPS fallback
- `CATALYSTS_JSON`, `ECONOMIC_CALENDAR_JSON`, or `MACRO_CALENDAR_JSON` for manually configured high-impact calendar items when public feeds do not expose them
- `MORNING_HISTORY_PATH` for local narrative-repeat suppression history
- `GMAIL_TOKEN_JSON` for Gmail in Railway
- `MODEL_RUNNER_MODE=cloud` and `VALUATION_MODEL_PATH=models/valuation/runner.py` for `/deepbrief` model intelligence

Catalyst calendar JSON format:

```json
[
  { "bucket": "today", "label": "Powell speech" },
  { "date": "2026-06-12", "label": "US CPI" },
  { "bucket": "week", "label": "BOJ meeting", "region": "jp" }
]
```

```env
TELEGRAM_BOT_TOKEN=
TELEGRAM_ALLOWED_USER_ID=
GEMINI_API_KEY=
AGENT_MODE=cloud
TELEGRAM_MODE=webhook
PUBLIC_URL=https://your-app.up.railway.app
GEMINI_MODEL=gemini-2.5-flash
OPENAI_API_KEY=
OPENAI_MODEL=
CATALYSTS_JSON=
ECONOMIC_CALENDAR_JSON=
MACRO_CALENDAR_JSON=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback
GMAIL_TOKEN_JSON=
MODEL_RUNNER_MODE=cloud
VALUATION_MODEL_PATH=models/valuation/runner.py
PYTHON_BIN=python3
VALUATION_TIMEOUT_MS=30000
WATCHLIST_VALUATION_ENABLED=true
```

Python dependencies are installed from:

```text
models/valuation/requirements.txt
```

The root `postinstall` script runs:

```sh
python3 -m pip install -r models/valuation/requirements.txt || true
```

If Railway does not install Python dependencies during `postinstall`, set the Railway build command to:

```sh
npm install && python3 -m pip install -r models/valuation/requirements.txt
```

Security:

- Tickers must match `A-Z`, dot, or hyphen, max 10 characters.
- The app uses `spawn` with array args, not shell execution.
- Cloud mode will not run the local Python model unless `MODEL_RUNNER_MODE=cloud` and the file exists.

Limitations:

- The included `models/valuation/model.py` is a fallback heuristic, not your full valuation engine.
- If your real model prints unstructured text, Telegram will return a concise text block but some fields may show `n/a`.
- For best `/analyze` output, make the Python model print JSON.

## Security

- Telegram allowlist applies to every command except `/whoami`.
- Cloud mode disables `/ask_codex` and `/chrome`.
- Gmail OAuth token JSON is printed only during `/gmail_code` or `/gmail_export_token` so you can copy it to Railway Variables.
- Gmail is read-only.
- No arbitrary shell execution from Telegram.
- Financial responses use interpretation language, not personalized buy/sell advice.

## Project Structure

```text
src/
  ai/
    marketSummarizer.js
    router.js
    summarizer.js
    providers/
      gemini.js
      openai.js
  bot.js
  commands/
    earnings.js
    gmail.js
    index.js
    market.js
    news.js
    system.js
    valuation.js
    watchlist.js
  schedulers/
    dailyDigest.js
  services/
    chrome.js
    codex.js
    earnings.js
    emailDigest.js
    gmail.js
    localBridge.js
    marketData.js
    marketIntel.js
    morning.js
    news.js
    telegram.js
    valuation.js
    watchlist.js
  utils/
    env.js
    fetch.js
    format.js
    safeJson.js
    time.js
```
