#!/usr/bin/env bash
# Crops the 2x studio captures (scripts/capture/*.mjs) into the site's images.
# Usage: scripts/process-shots.sh <raw-dir>   (raw files are <name>-<dark|light>.png at 2880x1800)
set -euo pipefail
RAW="${1:?raw capture folder}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/public/shots"
mkdir -p "$OUT"

# name source crop widths...
emit() {
  local name=$1 src=$2 crop=$3; shift 3
  for theme in dark light; do
    local tmp="$OUT/.$name-$theme.png"
    magick "$RAW/$src-$theme.png" -crop "$crop" +repage "$tmp"
    for w in "$@"; do
      magick "$tmp" -resize "${w}x" -strip -quality 52 "$OUT/$name-$theme-$w.avif"
      magick "$tmp" -resize "${w}x" -strip -quality 80 "$OUT/$name-$theme-$w.webp"
    done
    rm -f "$tmp"
  done
}

emit hero editor 2880x1800+0+0 720 1200 1800 2400
emit stage motion 1748x984+258+152 800 1400
emit motion motion 592x656+2266+122 592
emit audio audio 592x1158+2266+122 592
emit timeline editor 2880x470+0+1310 1200 2400
emit fmt-169 editor 1748x984+258+152 560 1120
emit fmt-916 fmt-916 552x984+856+152 320 552
emit fmt-11 fmt-11 984x984+640+152 400 800
emit fmt-45 fmt-45 786x984+739+152 400 786
emit annotate annotate 2880x1800+0+0 720 1200 1800 2400
emit pill pill 806x94+1038+854 403 806
emit mark editor 606x276+1400+860 606
