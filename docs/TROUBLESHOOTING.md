# Real-World Linux & Hyprland Video Editor Edge Cases (Solved in Reaper)

Building a Screen Studio-class recorder and video editor on Linux Wayland/Hyprland hits dozens of real-world engineering traps that desktop tutorials gloss over. Here is every major problem Reaper solves and how to diagnose issues fast.

---

## 1. Fractional DPI Scaling Breaks Cursor Tracking (`eDP-1` @ 1.333× / 1.25×)
- **Problem**: `hyprctl monitors -j` reports **physical** pixels (`2560×1600`), while `hyprctl cursorpos` reports **logical** coordinates (`0..1920`, `0..1200`). Normalizing cursor coordinates against physical width clamps the rendered cursor to 75% of the screen.
- **Reaper's Fix**: `HyprMonitor::logical_rect()` divides physical dimensions by `scale` (and swaps width/height when `transform % 2 == 1` for rotated monitors) before normalizing cursor coordinates.

## 2. 10-bit HEVC/AV1 Captures Stutter in Browser/WebKitGTK Previews on NVIDIA
- **Problem**: Hardware 10-bit HEVC/AV1 (`hevc_10bit`, `av1_10bit`) is razor-sharp for terminal text, but Chromium/WebKitGTK on Linux NVIDIA frequently falls back to CPU software decode for 10-bit 4:4:4/p010 streams, causing laggy scrubbing.
- **Reaper's Fix**: Keep the lossless-grade 10-bit master for final NVENC export, and automatically transcode a lightweight **1080p 8-bit `yuv420p` short-GOP (`-g 30`) `h264_nvenc` proxy** (`{id}.proxy.mp4`) immediately on recording stop. Studio plays the proxy at locked 60fps; FFmpeg exports from the full-quality master.

## 3. `gpu-screen-recorder` Wayland Pitfalls
- **Problem A (`-w focused`)**: `-w focused` is X11-only in `gpu-screen-recorder` and fails under Hyprland Wayland.
  - **Fix**: Reaper resolves the selected or focused window via Hyprland IPC (`j/clients` / `j/activewindow`) and passes `-w region -region WxH+X+Y`.
- **Problem B (Dual `-a` audio flags)**: Passing `-a default_output -a default_input` writes two separate audio tracks; browsers, X/Twitter, and QuickTime only play track 1, silently dropping your mic.
  - **Fix**: Reaper merges both into a single track with `-a "default_output|default_input"`.
- **Problem C (Replay `-bm cbr`)**: Passing `-bm cbr -q very_high` fails in `gpu-screen-recorder` (CBR expects a numeric bitrate, not a quality preset).
  - **Fix**: Reaper uses `-bm qp -q very_high` for RAM replay buffers.

## 4. FFmpeg `alphamerge` Infinite-Loop Hang on Static Masks
- **Problem**: Feeding `-loop 1 -i frame_mask.pgm` into `[fg][mask]alphamerge` without finite duration hangs FFmpeg forever because `alphamerge` runs until all inputs reach EOF.
- **Reaper's Fix**: Only the backdrop carries `-loop 1 -framerate <fps> -t <out_duration_s>`, while the single-frame rounded-corner PGM mask is passed without `-loop 1` so `alphamerge` repeats its frame cleanly and exits the instant the video stream finishes.

## 5. Audio/Video Desync at Speed > 2× or Silent Recordings
- **Problem**: FFmpeg's `atempo` rejects values outside `0.5..=2.0`, and mapping `[1:a]` crashes on silent recordings that have no audio stream.
- **Reaper's Fix**: `build_atempo_chain()` chains filters automatically (e.g. `2.5× -> atempo=2.0,atempo=1.2500`), and `source_has_audio()` probes via `ffprobe` before adding an audio map.

## 6. Laptop Battery / NVIDIA dGPU D3cold Wakeups
- **Problem**: Running a permanent Electron/GTK-Vulkan overlay keeps `/dev/nvidia0` awake continuously on hybrid Intel+NVIDIA laptops (~5–10 W drain).
- **Reaper's Fix**: `bin/reaper-pill` runs pure `gtk4-layer-shell` with `GSK_RENDERER=cairo` (`0 MiB` NVIDIA VRAM, `<20 MB` RAM). The NVIDIA NVENC engine only wakes while actively recording or exporting.

## 7. Security of Local Capture Daemons
- **Problem**: Unauthenticated `localhost` bridges with `Access-Control-Allow-Origin: *` allow any malicious webpage you visit to trigger screen captures or write arbitrary files via path traversal.
- **Reaper's Fix**: Per-run 48-hex-char bearer token (`0600` in `$XDG_RUNTIME_DIR/reaper/bridge.token`), strict `Origin` allowlist, strict `Content-Type: application/json` enforcement (`415` on `text/plain`), strict `sanitize_filename()` + `validate_project_id()`, and strict Tauri CSP.

## 8. Keeping the Floating Pill Out of Screenshots & Screen Recordings
- **Problem**: Using Hyprland's `no_screen_share = true` on overlay layers causes Hyprland to stamp a solid black rectangle over the layer's bounding box during `screencopy` / screenshots.
- **Reaper's Fix**: Never set `no_screen_share = true` on `reaper-*` layer rules. Instead, `reaper-overlay` explicitly dismisses its pill, popovers, corner toasts, and tray before `screencopy` (with a Wayland display sync) and uses `park.rs` to move or hide the pill clear of recorded monitors/windows.
