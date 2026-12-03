#!/usr/bin/env bash
# Rebuilds app/fonts from the geist package: weights 400 to 500, Latin plus the
# punctuation, arrows and signs the page uses. Needs fonttools (pyftsubset).
set -euo pipefail
SITE="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$SITE/node_modules/geist/dist/fonts"
TMP="${TMPDIR:-/tmp}/reaper-site-fonts"
mkdir -p "$TMP" "$SITE/app/fonts"
UNICODES="U+0020-007E,U+00A0-00FF,U+2010-2027,U+2032-2033,U+2190-2193,U+2212,U+2318,U+2122"
for pair in "geist-sans/Geist-Variable.woff2:Geist" "geist-mono/GeistMono-Variable.woff2:GeistMono"; do
  src="$SRC/${pair%%:*}"
  name="${pair##*:}"
  fonttools varLib.instancer "$src" wght=400:500 -o "$TMP/$name.ttf" -q
  pyftsubset "$TMP/$name.ttf" --unicodes="$UNICODES" \
    --layout-features='kern,liga,calt,tnum,case,ss01' --flavor=woff2 \
    --output-file="$SITE/app/fonts/$name-latin-400-500.woff2"
done
cp "$SITE/node_modules/geist/LICENSE.txt" "$SITE/app/fonts/OFL.txt"
