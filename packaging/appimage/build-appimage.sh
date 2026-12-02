#!/usr/bin/env bash
# Builds a self-contained Reaper Studio AppDir / AppImage (core Rust binaries + on-demand Electron Studio).
set -euo pipefail

ROOT="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
APPDIR="${1:-$ROOT/dist-appimage/Reaper.AppDir}"
rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/bin" "$APPDIR/usr/share/reaper/dist" "$APPDIR/usr/share/applications" "$APPDIR/usr/share/icons/hicolor/scalable/apps"

for b in reaper-bridge reaper-overlay reaper-render reaper-mcp; do
    if [ ! -x "$ROOT/target/release/$b" ]; then
        echo "build-appimage: missing release binary $b (run cargo build --release first)" >&2
        exit 1
    fi
    install -m755 "$ROOT/target/release/$b" "$APPDIR/usr/bin/$b"
done

install -m755 "$ROOT/bin/reaper" "$APPDIR/usr/bin/reaper-studio"
cp -r "$ROOT/dist/." "$APPDIR/usr/share/reaper/dist/"
if [ -d "$ROOT/electron" ]; then
    mkdir -p "$APPDIR/usr/lib/reaper-studio"
    cp -r "$ROOT/electron/." "$APPDIR/usr/lib/reaper-studio/"
fi
install -m644 "$ROOT/packaging/reaper.desktop" "$APPDIR/io.github.kitsunekode.Reaper.desktop"
install -m644 "$ROOT/packaging/reaper.desktop" "$APPDIR/usr/share/applications/io.github.kitsunekode.Reaper.desktop"
install -m644 "$ROOT/public/favicon.svg" "$APPDIR/io.github.kitsunekode.Reaper.svg"
install -m644 "$ROOT/public/favicon.svg" "$APPDIR/usr/share/icons/hicolor/scalable/apps/io.github.kitsunekode.Reaper.svg"

cat > "$APPDIR/AppRun" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "$0")")"
export PATH="$HERE/usr/bin:$PATH"
export REAPER_DIST_DIR="$HERE/usr/share/reaper/dist"
exec "$HERE/usr/bin/reaper-studio" "${@:-studio}"
EOF
chmod 755 "$APPDIR/AppRun"

if command -v appimagetool >/dev/null 2>&1; then
    OUT="$ROOT/dist-appimage/Reaper-Studio-x86_64.AppImage"
    ARCH=x86_64 appimagetool "$APPDIR" "$OUT"
    echo "Built AppImage: $OUT"
else
    echo "Prepared AppDir at $APPDIR (install appimagetool to pack into .AppImage)"
fi
