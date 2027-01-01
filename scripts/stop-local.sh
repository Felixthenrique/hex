#!/usr/bin/env bash
set -euo pipefail
launchctl bootout "gui/$(id -u)/dev.tfelix.hex.local" >/dev/null 2>&1 || true
