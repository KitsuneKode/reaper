---
name: verify-reaper
description: Prove Reaper Studio works end-to-end (isolated bridge, capture/export parity, Studio rehearsal, overlay Cairo proofs, adapters, and benchmarks) without touching the owner's live desktop session.
---

# Verify Reaper (`pstack` Verification Skill)

"It compiles" is not evidence. Use this skill to prove changes against real binaries, real HTTP/CAS contracts, deterministic media fixtures, and headless renders — **never** touching the owner's live Wayland pointer, keyboard, focus, or active media.

## 1. Launch (Isolated, Side-by-Side Safe)

Always isolate state in a fresh private temp directory and random port:

```bash
WORK=$(mktemp -d "${TMPDIR:-/tmp}/reaper-verify-XXXXXX")
trap 'rm -rf "$WORK"' EXIT
export XDG_RUNTIME_DIR="$WORK/run"
export XDG_DATA_HOME="$WORK/data"
export XDG_STATE_HOME="$WORK/state"
export XDG_CONFIG_HOME="$WORK/config"
export REAPER_BRIDGE_PORT=0   # or pick an ephemeral free port in scripts/verify-bridge-contract.ts
```

Never run `shm_capture` or `reaper-overlay` against the owner's live Wayland compositor from tests; use headless Cairo proof tests (`cargo test -p reaper-overlay proof::`) or an isolated Wayland/Hyprland sandbox.

## 2. Doctor

```bash
./bin/reaper doctor
./bin/reaper status --json
./bin/reaper status --waybar
./bin/reaper setup hyprland --dry-run
./bin/reaper setup auto --dry-run
```

Confirm:
- All 4 release binaries (`reaper-bridge`, `reaper-overlay`, `reaper-render`, `reaper-mcp`) present.
- `status --json` / `status --waybar` returns valid JSON and spawns **zero** bridge/Studio/Electron processes when idle.
- `pgrep -f reaper-studio-app` is empty when Studio is closed.

## 3. Drive & Prove

Run the full deterministic verification stack:

```bash
./bin/reaper-gate
./bin/reaper-rehearse
```

For targeted feature verification, consult the feature map in `features/README.md`:
- [capture.md](./features/capture.md) — GSR args, Track-0 mix + discrete stems, fractional-scale region math, portal fallback, `recording.active` atomic marker, 0 MB Electron while recording.
- [export-parity.md](./features/export-parity.md) — Share H.264 default, aspect canvases (`16:9`, `1:1`, `4:5`, `9:16`), `browser_bar`, encoder-agnostic `reaper-render` (NVENC / VA-API / QSV / x264 / GIF), non-silent audio error propagation.
- [studio-ui.md](./features/studio-ui.md) — Base UI `shadcn/ui`, shared iOS-blue tokens, `@shadcn/lint`, CSS literal ratchet, 100/100 React Doctor, Agentation dev-only (zero bytes in `dist/`), Playwright Dark/Light/A11y rehearsal.
- [overlay-annotate.md](./features/overlay-annotate.md) — Headless Cairo light/dark pill & Quick-Annotate proof sheets, redaction permanence, `appearance.json` contract.
- [adapters-packaging.md](./features/adapters-packaging.md) — `reaper-studio setup`, Waybar JSON, Kuwai first-party rules/Island, Omarchy theme hook, HyDE, `PKGBUILD`, `flake.nix`, Flatpak, AppImage.

## 4. Evidence

Every verification run must produce inspectable artifacts:
- Command exit codes + test counts (Rust workspace, `bun test`, `verify-bridge-contract.ts`, `tokens:check`, `react-doctor`).
- Headless overlay proof PNGs (`REAPER_PROOF_DIR="$WORK/proofs" cargo test -p reaper-overlay proof::`).
- Studio rehearsal output (console error count = 0, overflow = 0, bundle check confirming `agentation` absent from `dist/`).

## 5. Benchmarks (`pstack` `/benchmark-checklist`)

Before claiming a performance win, measure and record median + range across alternating runs on a 10-minute synthetic 1440p60 / 4K60 fixture:
1. Capture p95/p99 frame-time delta vs bare `gpu-screen-recorder`.
2. Process-tree PSS separately for: idle, active recording (must have **0 Electron processes**), Studio open, and active export.
3. Export elapsed time per media minute + peak RAM + actual encoder used.
4. Seek-to-correct-frame p95 latency in Studio preview.

## 6. Cleanup

Confirm the ephemeral bridge process is terminated and `$WORK` is removed, while any exported evidence copied outside `$WORK` remains intact.
