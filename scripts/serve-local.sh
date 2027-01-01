#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
SUPPORT="$HOME/Library/Application Support/Hex"
NODE="${HEX_NODE:-$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node}"
[[ -x "$NODE" ]] || NODE="$(command -v node)"
export PATH="$(dirname "$NODE"):/opt/homebrew/bin:/usr/bin:/bin:$PATH"
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
umask 077
mkdir -p "$SUPPORT/worker-state"
"$NODE" "$ROOT/node_modules/wrangler/bin/wrangler.js" dev --local --ip 127.0.0.1 --port 15221 --test-scheduled --var HEX_DEVELOPMENT:1 --persist-to "$SUPPORT/worker-state" &
worker=$!
trap 'kill "$worker" 2>/dev/null || true' EXIT INT TERM
for ((i=0;i<60;i++)); do
  if curl -fsS --max-time 2 http://127.0.0.1:15221/api/health 2>/dev/null | grep -q 'cloudflare-worker'; then break; fi
  kill -0 "$worker" || exit 1
  sleep 1
done
curl -fsS --max-time 3 http://127.0.0.1:15221/api/health | grep -q 'cloudflare-worker'
while kill -0 "$worker" 2>/dev/null; do
  curl -fsS --max-time 25 -X POST 'http://127.0.0.1:15221/cdn-cgi/local/explorer/api/local/scheduled?worker=hex-monitor' -H 'Content-Type: application/json' -d "{\"cron\":\"*/5 * * * *\",\"scheduled_time\":$($NODE -p 'Date.now()')}" || true
  echo
  sleep 60 &
  wait $! || true
done
wait "$worker"
