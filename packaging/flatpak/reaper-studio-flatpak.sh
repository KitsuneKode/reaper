#!/usr/bin/env bash
set -euo pipefail
export PATH="/app/bin:${PATH}"
export REAPER_DIST_DIR="/app/share/reaper/dist"
export REAPER_PORTAL_ONLY=1
if [ $# -eq 0 ]; then
    exec /app/bin/reaper-studio studio
fi
exec /app/bin/reaper-studio "$@"
