# Reaper — Native Linux & Hyprland Launch-Video Studio

> **Screen Studio + Non-Destructive Screenshot Annotator + AI Auto-Cut + Agent-Scriptable NVENC Engine**, built natively for **Hyprland**, **Arch**, and **Omarchy**.

## Why Reaper Exists

Linux creators and engineers have had to glue together five disconnected tools (`grim`, `slurp`, `satty`, `gpu-screen-recorder`, `kdenlive`/`ffmpeg`) and still didn't get smooth cursor spring physics, automatic click-triggered zooms, concentric launch-video framing, AI silence removal, or a floating capture pill that never shows up in recordings.

Reaper replaces the entire screenshot + screen recording + product-launch video toolkit with a **hybrid 3-layer architecture** engineered specifically for Wayland/Hyprland:

1. **Native `gtk4-layer-shell` Floating Pill (`reaper-overlay`)**: `<20 MB` RAM, `0 MiB` NVIDIA VRAM idle (`GSK_RENDERER=cairo` + `GDK_DISABLE=gl,vulkan`), floats across all workspaces (`Layer.OVERLAY`, `KeyboardMode.NONE`), and automatically hides/parks itself out of screenshots and same-monitor recordings.
2. **Rust Capture & WYSIWYG NVENC Compositor (`reaper-core` + `reaper-bridge`)**:
   - Direct Hyprland `.socket.sock` IPC cursor tracking at 60 Hz (zero process forks) normalized to **logical** monitor geometry (fractional scaling & rotation safe).
   - Hardware `gpu-screen-recorder` capture (HEVC/AV1 10-bit NVENC + merged `default_output|default_input` audio + RAM QP instant replay).
   - Automatic 1080p 8-bit short-GOP H.264 preview proxy generation on stop so Studio scrubs at a locked 60fps even on NVIDIA Wayland.
   - Pure-Rust angled gradient backdrop + soft SDF drop shadow + anti-aliased rounded corners (`alphamerge`) + per-frame animated zoom/pan + webcam PiP + cuts + transitions + `atempo` audio speed sync + 2-pass palette GIF export.
3. **Minimal Craft Studio UI (`dist/` served directly by `reaper-bridge` or Tauri v2)**:
   - Concentric geometry (`24px -> 18px -> 12px -> 10px`), Dark/Light studio modes, 5 accents.
   - YouTube-grade playback ergonomics: hold Space or video for 2×, Up/Down volume OSD, Left/Right 5s→15s accumulated seek, timeline hover frame preview + chapter titles, localStorage resume, double-click fullscreen, `I` PiP, 300ms-delayed spinner.
   - Movable/resizable **Webcam Face Bubble** (Circle / Squircle / Rounded) with **Auto-Shrink on Zoom** and **iPhone-as-Camera** support.
   - **AI Remove Silences** (`silencedetect` with 180ms natural breath margin + click any red cut to keep the pause) and **Agent-First CLI/API** so Claude/Codex/Gemini can analyze, edit, and render videos autonomously.

## Quick Start (Arch / Omarchy / Hyprland)

```sh
# 1. Core runtime tools (Arch / Omarchy)
sudo pacman -S --needed gpu-screen-recorder grim slurp wl-copy ffmpeg gtk4 gtk4-layer-shell python-gobject

# 2. Build Reaper bridge & Studio UI
cd /home/kitsunekode/Projects/reaper
cargo build --release -p reaper-bridge
bun install && bun run build

# 3. Launch
./bin/reaper pill     # Toggle the native Wayland floating capture pill
./bin/reaper studio   # Open Studio (served directly by reaper-bridge, zero dev server)
```

### Hyprland Integration (kuwai / Omarchy)

Add these rules and binds (already pre-wired in `kuwai`):

```ini
# Liquid Glass blur for the floating overlay (reaper-overlay hides/parks itself during capture)
layerrule = blur on, blur_popups on, ignore_alpha 0.25, no_anim on, match:namespace ^reaper-(pill|toast|pin|pins-tray|annotate)$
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
