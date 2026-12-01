# Reaper AI Agent CLI & HTTP API

Reaper is **agent-native**: every editing action (silence analysis, keeping specific pauses, adding auto-zoom keyframes, changing transitions/backdrops/speed/webcam PiP, and rendering via NVENC) is exposed over both `bin/reaper agent` and the token-authenticated local HTTP API (`http://127.0.0.1:1421`).

## Authentication

`reaper-bridge` generates a random 48-hex-char bearer token on startup and writes it with `0600` permissions to:
- `$XDG_RUNTIME_DIR/reaper/bridge.token` (fallback `~/.local/share/reaper/bridge.token`)

Pass it via `X-Reaper-Token: <token>` and `Content-Type: application/json` on all `POST` calls.

## CLI Workflow for AI Agents

```sh
# List all persisted projects (full JSON)
reaper agent projects

# List detected V4L2 / iPhone virtual cameras
reaper agent cameras

# 1. Analyze audio track for dead air / awkward silences (natural 180ms breath margin)
reaper agent analyze vid-abc1234567 --apply

# 2. Refine edits (e.g. "keep the pause around 8.5s, use dissolve transition, 1.15x speed")
reaper agent patch vid-abc1234567 '{"keep_pause_near_ms": 8500, "transition": "dissolve", "speed": 1.15}'

# 3. Hardware NVENC render (share | sharp | showcase | gif)
reaper agent render vid-abc1234567 sharp 60
```

## One-Shot Declarative Video Composition (`compose`)

Any AI agent can create, auto-cut, frame, zoom, and render a launch video from raw footage in a single JSON spec:

```json
{
  "title": "Reaper v0.0.3 Launch Take",
  "video_path": "/home/user/Videos/raw-take.mp4",
  "width": 1920,
  "height": 1080,
  "fps": 60,
  "duration_ms": 18000,
  "auto_cut": true,
  "transition": "fade",
  "speed": 1.15,
  "zooms": [
    {
      "id": "z-hero",
      "start_ms": 2000,
      "end_ms": 5800,
      "target_x": 0.42,
      "target_y": 0.36,
      "scale": 1.75,
      "easing": "smooth",
      "auto": false
    }
  ],
  "chapters": [
    { "t_ms": 0, "title": "Intro" },
    { "t_ms": 2000, "title": "Auto-Zoom Engine" }
  ],
  "export_preset": "sharp",
  "output_name": "reaper-launch-take"
}
```

Run:

```sh
reaper agent compose launch-spec.json
```

Returns `{ "project": { ... }, "export": { "output_path": "...", "size_bytes": ... } }`.
