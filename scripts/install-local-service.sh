#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SUPPORT="$HOME/Library/Application Support/Hex"
LABEL=dev.tfelix.hex.local
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$SUPPORT" "$HOME/Library/LaunchAgents"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
/usr/bin/python3 - "$ROOT" "$SUPPORT" "$PLIST" <<'PY'
import plistlib,sys
from pathlib import Path
root,support,plist=sys.argv[1:]
data=dict(Label='dev.tfelix.hex.local',ProgramArguments=['/bin/bash',root+'/scripts/serve-local.sh'],WorkingDirectory=root,RunAtLoad=True,KeepAlive=True,ThrottleInterval=10,StandardOutPath=support+'/service-worker.log',StandardErrorPath=support+'/service-worker.log',EnvironmentVariables={'PATH':'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin'})
Path(plist).write_bytes(plistlib.dumps(data))
PY
chmod 600 "$PLIST"
launchctl bootstrap "gui/$(id -u)" "$PLIST"
