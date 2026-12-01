# Reaper (`v0.0.1-alpha.1`)

All-in-one native **Hyprland Screen Studio**, **Non-Destructive Screenshot & Vector Annotator**, and **Lightweight Launch-Video Editor**.

## Highlights
- **Always-available draggable Floating Capture Pill**: switch between Region, Window, and Screen + Photo/Video + Mic + Auto-Zoom + live Pause/Stop timer.
- **Non-destructive Screenshot Studio**: instant `grim` + `hyprctl` capture, re-editable vector annotations (Arrow, Frame Box, Highlight, Blur/Redact, Step Counter, Text), concentric studio framing & backdrops, 1-click `wl-copy` PNG.
- **Launch-Video Studio**: `gpu-screen-recorder` NVENC capture + 120Hz cursor/click telemetry sidecar (`.kcap.json`), spring-smoothed cursor, **Auto-Zoom on clicks**, interactive zoom keyframes timeline, speed & trim controls, and NVENC (`H.264 / HEVC 10-bit / AV1 10-bit / GIF`) export.
- **Concentric Design System**: strict concentric corner nesting (`24px -> 18px -> 12px -> 10px`), Dark/Light studio modes, and 5 global accent themes (`Cobalt`, `Ultraviolet`, `Emerald`, `Amber`, `Rose`).

## Quick Run
```sh
# 1. Start the native Rust Hyprland/NVENC bridge (optional for live Wayland capture)
bun run bridge

# 2. Start the Studio UI
bun run dev

# 3. Native Tauri v2 desktop build (requires Arch extra/webkit2gtk-4.1)
sudo pacman -S webkit2gtk-4.1
bun run tauri:dev
```
