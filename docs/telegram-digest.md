# Telegram daily digest of the Today change feed (owner-approved 2026-12-01)

## Why

The owner does not want to open the site to learn whether anything changed. After each day's refresh, send the same
"since your last look" feed that Today shows (`frontend/lib/today-feed.mjs`, `buildFeed`) to the owner's Telegram.
Same rules as the page: dated facts from the stored cards, no score, no invented causes, AI text labelled.

Builds on branch `feat/today-change-feed`; this branch (`feat/telegram-digest`) starts from it.

## Checklist

### 1. Formatter: `frontend/lib/telegram-digest.mjs` (pure, tested)
- [ ] `formatDigest({ items, quietLine, marketDate, spy, regime, upcoming, siteUrl })` returns `{ text, quiet }`.
- [ ] Use Telegram HTML parse mode. Escape `& < >` in every piece of data.
- [ ] Layout:
  ```
  CHAINSTOX · Nov 30 close
  S&P +0.6% · Regime: healthy rotation

  • <b>NET</b> +21% in 5 days, S&P +6% (2.3× normal). No filing, estimate or earnings change on record.
  • <b>NVDA</b> valuation: price now roughly matches growth (was: implies less).
  • <b>CRM</b> reports tomorrow (Dec 2). Price assumes −1%/yr.

  Today → https://<site>/
  ```
  - Only items with `isNew` go in the list.
  - Each item is one line: the headline, plus `why` when the line stays short. Tickers link to `<site>/company/<T>`.
  - Group market-flips into the single line `buildFeed` already makes.
  - Add an "Upcoming" line for earnings and the Fed within 3 days that are not already in the list.
- [ ] Stay under Telegram's 4096-character limit. Cut whole items and end with "…and N more on Today →".
- [ ] Quiet day (no new items): text is the one line `"<date> close: nothing new since <lastSeen>. Readings unchanged."`, with `quiet: true`.
- [ ] Tests in `frontend/scripts/telegram-digest-test.mjs`, run with npm script `test:telegram-digest`. Cover:
  - escaping;
  - the length cut;
  - the quiet line;
  - ticker links;
  - no item without `isNew`.

### 2. Sending: action `telegram-digest` in `frontend/app/api/research/route.ts` (owner only, via `requireOwner`)
- [ ] Load the holdings the same way Today does (`loadToday` from `lib/today-server.ts`) plus the environment.
      Use the server-side loaders that Today's page and route already use, for market date, S&P move and regime.
- [ ] State file `.cache/daily/telegram.json`: `{ lastSentMarketDate, lastSentAt }`.
  - `lastSeen` for `buildFeed` is `lastSentMarketDate`. With no state yet, use the market date − 7 days.
  - Send at most once per market date. If `lastSentMarketDate` already equals the current market date, return `{ status: "SKIPPED", reason: "already sent" }`.
    This covers restarts and redeploys on the same data, which must not send again.
- [ ] Env, read at request time:
  - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. When either is missing, return `{ status: "OFF" }` and send nothing.
  - `TELEGRAM_QUIET_DAYS` = `line` (default; send the one-line quiet message) or `skip`.
  - Site URL: `https://${CHAINSTOX_DOMAIN}` when set, else `https://chainstox.alvin-lim.com`.
- [ ] Send with `fetch("https://api.telegram.org/bot<token>/sendMessage")`, using `parse_mode: "HTML"` and `link_preview_options: { is_disabled: true }`.
      Use a 15 s timeout.
- [ ] Never log or return the token, not even in an error message. Strip it from any error text.
- [ ] Write the state file only after Telegram answers `ok: true`.
- [ ] `dry=1` returns `{ status: "DRY", text }` without sending and without writing state. Owner only, like the rest.

### 3. Trigger: `engine/daily_refresh.py`
- [ ] When `run()` ends in DONE, call the action once:
  - POST `${CHAINSTOX_INTERNAL_ORIGIN or http://127.0.0.1:3000}/api/research?action=telegram-digest`;
  - send the header `x-chainstox-key: $CHAINSTOX_OWNER_KEY`;
  - use stdlib `urllib` with a 30 s timeout.
- [ ] Skip the call when `CHAINSTOX_OWNER_KEY` is unset.
- [ ] Any failure is written to the refresh log in one line. It never changes the run's state, and never raises.
- [ ] Test in `tests/test_daily_refresh.py`, with the HTTP call monkeypatched. Check that:
  - the digest is called once after DONE;
  - it is not called after a failed run;
  - an exception in the digest leaves the state DONE.
- [ ] Run the Python tests in docker, because local Python lacks the dependencies.
      From the worktree root:
      `docker run --rm -v "$PWD":/app -w /app --entrypoint python3 chainstox:latest -m pytest tests/test_daily_refresh.py -q`

### 4. Setup helpers and docs
- [ ] `frontend/scripts/telegram-chat-id.mjs`. It reads `TELEGRAM_BOT_TOKEN` from the env, calls `getUpdates`, and prints each
      chat's id, type and first name or title. It never prints the token. Usage goes in a comment at the top: the owner
      first sends any message to the bot.
- [ ] `deploy/env.example`: add `TELEGRAM_BOT_TOKEN=`, `TELEGRAM_CHAT_ID=` and `TELEGRAM_QUIET_DAYS=line`, with a short comment
      on how to get each (BotFather, then the chat-id script).
- [ ] No compose change is needed, because the app container already loads `.env`. Confirm this by reading `deploy/oracle/docker-compose.yml`.

### 5. Checks before done
- [ ] In `frontend/`: `npm run typecheck`, `npm run lint`, `npm run test:telegram-digest` and `npm run test:today-feed` pass, and `npm run build` succeeds.
- [ ] The Python test above passes.
- [ ] Commit on `feat/telegram-digest`. Do not push, deploy, send any real Telegram message, or touch `main` or `.env` files.

## Out of scope
- Bot commands such as `/nvda`, which need polling or a webhook.
- Web push.
