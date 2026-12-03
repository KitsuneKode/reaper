# Reaper — Native Linux & Hyprland Launch-Video Studio

> **Screen Studio + Non-Destructive Screenshot Annotator + AI Auto-Cut + Agent-Scriptable NVENC Engine**, built natively for **Hyprland**, **Arch**, and **Omarchy**.

## Why Reaper Exists

Linux creators and engineers have had to glue together five disconnected tools (`grim`, `slurp`, `satty`, `gpu-screen-recorder`, `kdenlive`/`ffmpeg`) and still didn't get smooth cursor spring physics, automatic click-triggered zooms, concentric launch-video framing, AI silence removal, or a floating capture pill that never shows up in recordings.

Reaper replaces the entire screenshot + screen recording + product-launch video toolkit with a **hybrid 3-layer architecture** engineered specifically for Wayland/Hyprland:

1. **Native `gtk4-layer-shell` Floating Pill (`reaper-overlay`)**: `<20 MB` RAM, `0 MiB` NVIDIA VRAM idle (`GSK_RENDERER=cairo` + `GDK_DISABLE=gl,vulkan`), floats across all workspaces (`Layer.OVERLAY`, `KeyboardMode.NONE`), shows a **live PipeWire mic VU meter** while recording, includes **Quick Annotate** (`G` toggles framed studio backdrops) and an interactive **Scroll Capture HUD** (`reaper scroll-shot`), and automatically hides/parks itself out of screenshots and same-monitor recordings.
2. **Rust Capture & True 10-bit GPU Compositor (`reaper-core` + `reaper-scene` + `reaper-render` + `reaper-bridge`)**:
   - Direct Hyprland `.socket.sock` IPC cursor & shape tracking at 60 Hz (zero process forks) normalized to **logical** monitor geometry (fractional scaling & rotation safe).
   - Hardware `gpu-screen-recorder` capture (HEVC/AV1 10-bit NVENC + discrete `system` / `mic` audio tracks + RAM QP instant replay).
   - Automatic 1080p 8-bit short-GOP H.264 preview proxy + waveform peak generation on stop so Studio scrubs at a locked 60fps even on NVIDIA Wayland.
   - Vulkan/wgpu 10-bit compositor (`Rgb10a2Unorm` → `rgba64le` → `p010le`) with 9-tap Catmull-Rom bicubic zoom, 16-tap IGN-jittered motion blur, 4 SDF vector cursor shapes + velocity trail blur, custom/live wallpaper backdrop blur, subtle 3D zoom tilt, per-segment speed ramps, dynamic webcam layout keyframes (`bubble` / `fullscreen` / `split` / `hidden`) + edge blur, cut transitions (`cut` / `fade` / `dissolve` / `zoom-punch`), burned-in word-highlighted Geist captions (`pill` / `karaoke` / `outline` / `minimal`), live SSE export progress + cancel, and one-click clipboard file copy.
3. **Minimal Craft Studio UI (`dist/` served directly by `reaper-bridge` or Electron)**:
   - Concentric geometry (`24px -> 18px -> 12px -> 10px`), Dark/Light studio modes, live 3D tilt & transition preview parity.
   - Pro timeline ergonomics: **draggable & resizable zoom blocks, speed ramps, captions, and webcam keyframes with magnetic snapping**, double-click zoom track to add, quiet-pause waveform highlights (click to cut), hover frame preview, `J/K/L` shuttle, hold `Space` for 2×, `I`/`O` trim, `S` cut, `Z` zoom, `R` speed ramp, `C` caption, `[` / `]` jump between markers, and `Ctrl+Z` / `Ctrl+Y` undo/redo.
   - Movable/resizable **Webcam Face Bubble** (Circle / Squircle / Rounded) with **Auto-Shrink on Zoom**, dynamic layout keyframes, and **iPhone-as-Camera** support.
   - **AI Remove Silences** (`silencedetect` with 180ms natural breath margin), **Local AI Auto-Captions** (`voxtype` / `whisper-cli` + `.srt`/`.vtt` export), and **Agent-First CLI/API** so Claude/Codex/Gemini can analyze, edit, and render videos autonomously.

## Quick Start (Arch / Omarchy / Hyprland)

```sh
# 1. Core runtime tools (Arch / Omarchy)
sudo pacman -S --needed gpu-screen-recorder grim slurp wl-copy ffmpeg gtk4 gtk4-layer-shell python-gobject

# 2. Build Reaper binaries & Studio UI
cd /home/kitsunekode/Projects/reaper
cargo build --release --workspace
bun install && bun run build

# 3. Launch
./bin/reaper pill         # Toggle the native Wayland floating capture pill
./bin/reaper studio       # Open Studio (served directly by reaper-bridge, zero dev server)
./bin/reaper shot annotate # Capture region straight into Quick Annotate (G toggles backdrop)
./bin/reaper scroll-shot  # Interactive scroll capture HUD (--cli for terminal loop)
./bin/reaper doctor       # Verify environment, encoders, PipeWire, STT, and bridge health
```

### Hyprland Integration (kuwai / Omarchy)

Add these rules and binds (already pre-wired in `kuwai`):

```ini
# Liquid Glass blur for the floating overlay (reaper-overlay hides/parks itself during capture)
layerrule = blur on, blur_popups on, ignore_alpha 0.25, no_anim on, match:namespace ^reaper-(pill|toast|pin|pins-tray|annotate|scroll|glass)$
windowrule = float on, center on, size (monitor_w*0.84) (monitor_h*0.84), match:class ^(io\.github\.kitsunekode\.Reaper|dev\.kuwai\.reaper)$

# Hotkeys
bind = SUPER SHIFT, K, exec, reaper pill
bind = SUPER ALT, K, exec, reaper studio
```

## Guides

- [AI Agent CLI & HTTP API](docs/AGENT-API.md) — Let AI agents analyze silences, patch edits, compose, and render NVENC launch videos.
- [Formats, reframing & the Shot on REAPER mark](docs/FORMATS.md) — Reels/TikTok/Shorts/YouTube/X/LinkedIn presets, follow-reframe for vertical, safe areas, the export mark and its font credit (Knewave, OFL).
- [iPhone as Camera on Linux](docs/IPHONE-CAMERA.md) — Use your iPhone over USB (`iproxy`) or Wi-Fi (`v4l2loopback` / RTSP) as your Webcam Face Bubble.
- [Real-World Linux Video Editor Edge Cases & Troubleshooting](docs/TROUBLESHOOTING.md) — Every Wayland, Hyprland, NVIDIA, PipeWire, and FFmpeg pitfall solved in Reaper.
