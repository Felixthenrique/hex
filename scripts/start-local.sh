#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
SUPPORT="$HOME/Library/Application Support/Hex"
NODE="${HEX_NODE:-$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node}"
[[ -x "$NODE" ]] || NODE="$(command -v node)"
export PATH="$(dirname "$NODE"):/opt/homebrew/bin:$PATH"
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
if curl -fsS --max-time 2 http://127.0.0.1:15221/api/health 2>/dev/null | grep -q cloudflare-worker; then echo 'Hex: http://127.0.0.1:15221/'; exit 0; fi
[[ -f node_modules/wrangler/bin/wrangler.js && -f frontend/dist/index.html ]] || { echo 'Execute npm ci, npm --prefix frontend ci e npm run build primeiro.'; exit 1; }
mkdir -p "$SUPPORT/worker-state"
"$NODE" node_modules/wrangler/bin/wrangler.js d1 migrations apply hex-db --local --persist-to "$SUPPORT/worker-state"
./scripts/install-local-service.sh
for ((i=0;i<45;i++)); do
 if curl -fsS --max-time 2 http://127.0.0.1:15221/api/health 2>/dev/null | grep -q cloudflare-worker; then echo 'Hex: http://127.0.0.1:15221/'; exit 0; fi
 sleep 1
done
echo 'O serviço não ficou saudável; confira o log do LaunchAgent.' >&2; exit 1
