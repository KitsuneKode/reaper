#!/usr/bin/env bash
set -euo pipefail
export REAPER_DIST_DIR="/app/share/reaper/dist"
export REAPER_PORTAL_ONLY=1
/app/bin/reaper-bridge &
bridge_pid=$!
trap 'kill -INT "$bridge_pid" 2>/dev/null || true' EXIT
exec zypak-wrapper /app/lib/reaper-studio/reaper-studio-app "$@"
