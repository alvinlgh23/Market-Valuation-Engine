#!/usr/bin/env bash
# Runs ON THE SERVER. Rebuilds ~/chainstox/.env from Bitwarden Secrets Manager (project valuation-engine).
#   bash ~/chainstox/env-from-bws.sh            write .env (refuses if Bitwarden is missing a key .env has)
#   bash ~/chainstox/env-from-bws.sh --check    only compare key names, change nothing
# Needs ~/chainstox/.bws-token (mode 600): the read-only token of the "oracle-prod" machine account.
# bws runs from the official bitwarden/bws Docker image, so nothing is installed on the server.
# Never prints secret values, only key names.
set -euo pipefail
DIR="${CHAINSTOX_DIR:-$HOME/chainstox}"
PROJECT_ID="${BWS_PROJECT_ID:-e662a175-aad6-461e-94fe-b521010a2e7f}"   # valuation-engine (not secret)
TOKEN_FILE="$DIR/.bws-token"
ENV_FILE="$DIR/.env"
CHECK_ONLY=0; [ "${1:-}" = "--check" ] && CHECK_ONLY=1

[ -f "$TOKEN_FILE" ] || { echo "No $TOKEN_FILE: keeping the current .env (Bitwarden not set up on this server)."; exit 0; }
[ "$(stat -c %a "$TOKEN_FILE")" = "600" ] || { echo "$TOKEN_FILE must be mode 600: chmod 600 $TOKEN_FILE"; exit 1; }

umask 077
TMP="$(mktemp "$DIR/.env.bws.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
BWS_ACCESS_TOKEN="$(cat "$TOKEN_FILE")" docker run --rm -e BWS_ACCESS_TOKEN bitwarden/bws \
  secret list "$PROJECT_ID" --output env --color no > "$TMP"
[ -s "$TMP" ] || { echo "Bitwarden returned no secrets for project $PROJECT_ID: .env left unchanged."; exit 1; }

keys() { grep -oE '^(export +)?[A-Za-z_][A-Za-z0-9_]*=' "$1" | sed -E 's/^export +//; s/=$//' | sort -u; }
if [ -f "$ENV_FILE" ]; then
  MISSING="$(comm -23 <(keys "$ENV_FILE") <(keys "$TMP"))"
  if [ -n "$MISSING" ]; then
    echo "These keys are in $ENV_FILE but not in Bitwarden. Add them there first (web app, project valuation-engine):"
    echo "$MISSING" | sed 's/^/  /'
    echo ".env left unchanged."
    exit 1
  fi
fi
echo "Bitwarden has $(keys "$TMP" | wc -l) keys; every key in the current .env is covered."
[ "$CHECK_ONLY" = 1 ] && { echo "Check only: .env unchanged."; exit 0; }

[ -f "$ENV_FILE" ] && cp -p "$ENV_FILE" "$DIR/.env.before-bws"
chmod 600 "$TMP" && mv "$TMP" "$ENV_FILE"
trap - EXIT
echo "Wrote $ENV_FILE from Bitwarden (previous copy: .env.before-bws)."
