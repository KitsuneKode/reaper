#!/usr/bin/env bash
# Builds a self-contained Reaper Studio AppDir / AppImage (core Rust binaries + on-demand Electron Studio).
set -euo pipefail

ROOT="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
APPDIR="${1:-$ROOT/dist-appimage/Reaper.AppDir}"

for b in reaper-bridge reaper-overlay reaper-render reaper-mcp; do
    if [ ! -x "$ROOT/target/release/$b" ]; then
        echo "build-appimage: missing release binary $b (run cargo build --release first)" >&2
        exit 1
    fi
done
if [ ! -f "$ROOT/dist/index.html" ]; then
    echo "build-appimage: missing Studio UI dist/index.html (run bun run build first)" >&2
    exit 1
fi

if [ -e "$APPDIR" ] && [ ! -f "$APPDIR/.reaper-appdir" ] && [ ! -f "$APPDIR/io.github.kitsunekode.Reaper.desktop" ]; then
    if [ -d "$APPDIR" ] && [ -n "$(ls -A "$APPDIR" 2>/dev/null)" ]; then
        echo "build-appimage: refusing to overwrite non-empty directory that is not a Reaper AppDir: $APPDIR" >&2
        exit 1
    fi
fi

mkdir -p "$(dirname "$APPDIR")"
STAGE=$(mktemp -d "$(dirname "$APPDIR")/.reaper-appdir-stage.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT

mkdir -p \
    "$STAGE/usr/bin" \
    "$STAGE/usr/share/reaper/dist" \
    "$STAGE/usr/share/reaper/adapters" \
    "$STAGE/usr/share/fonts/reaper" \
    "$STAGE/usr/share/applications" \
    "$STAGE/usr/share/icons/hicolor/scalable/apps"

for b in reaper-bridge reaper-overlay reaper-render reaper-mcp; do
    install -m755 "$ROOT/target/release/$b" "$STAGE/usr/bin/$b"
done

install -m755 "$ROOT/bin/reaper" "$STAGE/usr/bin/reaper-studio"
if [ -x "$ROOT/bin/reaper-iphone-cam" ]; then
    install -m755 "$ROOT/bin/reaper-iphone-cam" "$STAGE/usr/bin/reaper-iphone-cam"
fi
cp -r "$ROOT/dist/." "$STAGE/usr/share/reaper/dist/"
if [ -d "$ROOT/adapters" ]; then
    cp -r "$ROOT/adapters/." "$STAGE/usr/share/reaper/adapters/"
fi
if [ -d "$ROOT/assets/fonts" ]; then
    cp -r "$ROOT/assets/fonts/." "$STAGE/usr/share/fonts/reaper/"
fi
if [ -d "$ROOT/electron" ]; then
    mkdir -p "$STAGE/usr/lib/reaper-studio"
    cp -r "$ROOT/electron/." "$STAGE/usr/lib/reaper-studio/"
fi
install -m644 "$ROOT/packaging/reaper.desktop" "$STAGE/io.github.kitsunekode.Reaper.desktop"
install -m644 "$ROOT/packaging/reaper.desktop" "$STAGE/usr/share/applications/io.github.kitsunekode.Reaper.desktop"
install -m644 "$ROOT/public/favicon.svg" "$STAGE/io.github.kitsunekode.Reaper.svg"
install -m644 "$ROOT/public/favicon.svg" "$STAGE/usr/share/icons/hicolor/scalable/apps/io.github.kitsunekode.Reaper.svg"
: > "$STAGE/.reaper-appdir"

cat > "$STAGE/AppRun" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "$0")")"
export PATH="$HERE/usr/bin:$PATH"
export REAPER_DIST_DIR="$HERE/usr/share/reaper/dist"
if [ $# -eq 0 ]; then
    exec "$HERE/usr/bin/reaper-studio" studio
fi
exec "$HERE/usr/bin/reaper-studio" "$@"
EOF
chmod 755 "$STAGE/AppRun"

rm -rf "$APPDIR"
mv "$STAGE" "$APPDIR"
trap - EXIT

if command -v appimagetool >/dev/null 2>&1; then
    OUT="$ROOT/dist-appimage/Reaper-Studio-x86_64.AppImage"
    ARCH=x86_64 appimagetool "$APPDIR" "$OUT"
    echo "Built AppImage: $OUT"
else
    echo "Prepared AppDir at $APPDIR (install appimagetool to pack into .AppImage)"
fi
