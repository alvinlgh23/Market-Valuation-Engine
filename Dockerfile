# CHAINSTOX: the Next.js site and the Python engines in one image (public launch, 2026-11-27).
# Built on the Oracle Cloud Always Free Ampere server (linux/arm64) from source that deploy/deploy.sh sends from the
# owner's Mac (the nested engine repos are only complete there). State (.cache, data) is mounted at run time.

# --- 1. Build the site -------------------------------------------------------------------------
FROM node:22-bookworm-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
# Same npm as the owner's Mac (11.6.2): npm 10 reads the lockfile's optional wasm entries differently.
RUN npm install -g npm@11.6.2 --no-audit --no-fund && npm ci --no-audit --no-fund
COPY frontend/ ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# --- 2. Runtime: Python 3.13 + Node 22 + Chromium for the PDF note -----------------------------
FROM python:3.13-slim-bookworm
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    CHAINSTOX_INTERNAL_ORIGIN=http://127.0.0.1:3000 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates gnupg tini \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements-runtime.txt ./
RUN pip install -r requirements-runtime.txt
# Packages and Chromium come before the source, so a code change reuses these layers instead of downloading again.
COPY --from=web /app/frontend/node_modules ./frontend/node_modules
RUN cd frontend && npx playwright install --with-deps chromium && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 1001 chainstox && chown -R chainstox:chainstox /ms-playwright
COPY --chown=chainstox:chainstox . .
COPY --from=web --chown=chainstox:chainstox /app/frontend/.next ./frontend/.next
RUN mkdir -p /app/.cache /app/data/history /app/state \
 && chown chainstox:chainstox /app /app/frontend /app/.cache /app/data /app/data/history /app/state
USER chainstox
WORKDIR /app/frontend
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=10s --start-period=60s CMD curl -fsS http://127.0.0.1:3000/api/owner >/dev/null || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
# Owner 2026-11-30: every start of the app (a deploy, a restart) asks for today's daily refresh once the site answers,
# so the AI write-ups are made without waiting for the schedule. daily_refresh.py --start does nothing when today's run
# is done or running, and starts again a run that a restart cut off.
CMD ["sh", "-c", "(for i in $(seq 1 60); do sleep 10; if curl -fsS http://127.0.0.1:3000/api/owner >/dev/null 2>&1; then python3 -B /app/engine/daily_refresh.py --start >/dev/null 2>&1; break; fi; done) & exec npx next start -H 0.0.0.0 -p 3000"]
