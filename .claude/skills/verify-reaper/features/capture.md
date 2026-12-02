# Capture & Recording Lifecycle

## User Behavior
Recording via hotkey, pill, Island, or CLI uses `gpu-screen-recorder` with zero Electron processes, produces a shareable Track-0 mix alongside discrete stems, respects fractional display scales, and exposes live status atomically.

## How to Drive
- `cargo test -p reaper-core capture::`
- `cargo test -p reaper-capture`
- `./bin/reaper status --json && ./bin/reaper status --waybar`

## Expected Evidence
- GSR args contain `-keyint <fps>` (never `-keyint 1`), Track 0 merged `sys|mic` + discrete stems, and physical pixel scaling for 1.5×/1.25× fractional regions.
- `recording.active` is written atomically via temp+rename (`write_file_durable`).
- `status --json` / `status --waybar` returns idle JSON without spawning `reaper-bridge` or Electron.

## Failure Signals
- Any Electron process spawned during CLI/hotkey/pill recording.
- Stale `recording.active` surviving crash recovery.
