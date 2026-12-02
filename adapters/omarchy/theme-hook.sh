#!/usr/bin/env bash
# Omarchy theme-set hook adapter for Reaper Studio.
# Translates Omarchy's active theme (~/.config/omarchy/current/theme/) into
# Reaper's standard $XDG_STATE_HOME/reaper/appearance.json contract.
set -euo pipefail

STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/reaper"
OMARCHY_THEME="${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/current/theme"
OUT="$STATE_DIR/appearance.json"

mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true

mode="dark"
if [ -f "$OMARCHY_THEME/light.mode" ]; then
    mode="light"
fi

accent="#0a84ff"
if [ "$mode" = "light" ]; then
    accent="#007aff"
fi

tmp=$(mktemp "$STATE_DIR/.appearance.XXXXXX")
printf '{"version":1,"source":"omarchy","mode":"%s","accent":"%s"}\n' "$mode" "$accent" > "$tmp"
chmod 600 "$tmp"
mv -f "$tmp" "$OUT"
