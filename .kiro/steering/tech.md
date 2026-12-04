# Reaper: technology rules

## Toolchain

- Rust 2021 workspace (`Cargo.toml`), version shared via `[workspace.package]`. Bun for JS (`bun.lock`), Vite 6, TypeScript 5.8, Tailwind 4, React 19.
- Formatting and linting: `cargo fmt`, `clippy -D warnings`, `oxfmt`, `oxlint --deny-warnings` (with `@shadcn/lint`). Config in `clippy.toml`, `.oxfmtrc.json`, `.oxlintrc.json`.
- **The gate is the bar:** `TMPDIR=~/.cache/<task>/tmp bin/reaper-gate`. It runs cargo fmt/clippy/test, `tsc`, oxfmt, oxlint, token ratchet, `bun test`, Studio build, site build, screenshot parity (headless Chrome), React Doctor (must be 100/100) and shellcheck. Run it before declaring work done.
- `/tmp` is near its per-user quota on the owner's machine. Put temp files, screenshots and `TMPDIR` under `~/.cache/<task>`, and clean up afterwards.

## Rust workspace

Workspace lints: `unsafe_code = "forbid"`, and clippy denies `unwrap_used`, `expect_used`, `panic` (allowed only in tests via `clippy.toml`). Return `anyhow::Result` (binaries, glue) or `thiserror` types (core). Use `?` and context, not panics. Do not add `unsafe`; use `rustix` for syscalls.

### Crates and boundaries

| Crate | Owns | Depends on |
|---|---|---|
| `reaper-scene` | Pure motion math: springs, EDL/time maps, zoom camera, follow-reframe `ReframeTrack`, `CameraSync` / `camera_runs` / `FramePlan`. No I/O, no GPU. | serde only |
| `reaper-audio` | RNNoise, EBU R128, multitrack mix (streamed in 4096-frame blocks), voice-over, music ducking/loop, peaks (`PeakRuns`). | none internal |
| `reaper-core` | Capture orchestration (`capture.rs`, `camera_rec.rs`, `hypr.rs`, `telemetry.rs`), projects (`project.rs`), export dispatch (`export.rs`), shared render plan (`render_plan.rs`), formats, presets, preview, redaction, AI cut, ffmpeg fallback. | scene, audio |
| `reaper-render` | The wgpu/Vulkan compositor (`compositor.wgsl`), encoders (`encode.rs`), golden/parity tests. Binary exits 3 with no usable GPU. | core, scene, audio |
| `reaper-capture` | Wayland probes (`wayland_probe`, `dmabuf_probe`, `shm_capture`). Small and standalone. | serde only |
| `reaper-bridge` | The `127.0.0.1` HTTP API and SSE, auth, lanes (control, heavy, media, events, upload), supervision tick, serves `dist/`. | core, scene, audio |
| `reaper-overlay` | gtk4-layer-shell pill, freeze-frame screenshots, Quick Annotate, pins, toasts. A frozen surface unless a task says otherwise (see HANDOFF item 6). | core, capture |
| `reaper-mcp` | stdio MCP server for agents. Talks to the bridge, not to core internals. | none internal |

Rules:

- Dependencies point downward: `scene`/`audio` know nothing of `core`; `core` knows nothing of `render`, `bridge` or `overlay`. Do not add a reverse edge or a new cross-crate dependency without a reason in the PR.
- Behaviour that both preview and export need goes in `reaper-scene` (math) or `reaper-core` (plan/layout), then gets a golden fixture and a TypeScript port tested against the same fixture. Never fix a visual bug in one renderer only.
- The Studio talks to the engine only through the bridge HTTP API (`src/lib/bridge.ts`). `scripts/verify-bridge-contract.ts` checks the contract; keep Rust routes and TS client in step.
- Long work runs as a job with progress, cancel and reaping. Child processes (gsr, ffmpeg, pw-cat, `systemd-inhibit`) are owned, journalled where they affect recovery (pid + start time + boot id), and killed only after a stall window, not a short timeout.
- Capture timestamps use `CLOCK_MONOTONIC`, placed against the primary's first-frame stamp (`-write-first-frame-ts`). Fall back to wall clock only when no stamp exists.
- Persisted formats are versioned and migrated on load (`ReaperProjectWire`, `FrameStyleWire`, `fold_legacy_camera_offset`). Write only the new shape; keep reading the old.
- Kill points for crash tests are `capture::commit_point` (a no-op outside tests). New durable steps in start/stop/recovery need one.

## GPU compositing (wgpu/Vulkan)

- Backend is Vulkan through wgpu (`wgpu` with `vulkan` + `wgsl` only). The shader is `crates/reaper-render/src/compositor.wgsl`; keep `naga` validation tests passing.
- Pipeline is 10-bit end to end where possible: `rgba64be` input, `Rgb10a2Unorm` target, `rgba64le`, `p010le` out. It falls back to 8-bit and, failing that, to software. The fallback must be explicit in logs and in the result, not silent.
- Sampling: 9-tap Catmull-Rom bicubic for zoom/downscale (bicubic unless 1:1); 16-tap IGN-jittered motion blur; SDF vector cursor shapes with velocity trail; pre-blurred wallpaper backdrops.
- Any new shader uniform needs a Rust struct update, a golden/parity test, and the equivalent in the ffmpeg fallback or an entry in `fallback_gaps` so the fallback refuses honestly.
- Output geometry always comes from `format::export_layout` / `export_out_height`. Never compute canvas size independently in an exporter.

## Hardware encoder fallback policy

Order is vendor-first, then software. Implemented in `crates/reaper-render/src/encode.rs` (`candidates`):

- `share` (H.264): `h264_nvenc` → `h264_vaapi` → `h264_qsv` → `libx264`.
- `sharp` (HEVC): hevc NVENC → VA-API → QSV → `libx265`, then `libx264`. 10-bit candidates are tried before 8-bit.
- `showcase` (AV1): av1 NVENC → VA-API → QSV → SVT-AV1, then the H.264 chain.
- `gif`: GIF only.

Rules: probe each candidate for real (do not trust `ffmpeg -encoders` alone); choose once per job; pick the VA-API driver from the render node's vendor (`iHD` for Intel, `radeonsi` for AMD) and never force `LIBVA_DRIVER_NAME=nvidia` on hybrid laptops unless `REAPER_VAAPI_DECODE=1`. The preview/proxy chain is NVENC → VA-API → x264, H.264 4:2:0, no B-frames, keyframe every half second. Capture (gpu-screen-recorder) keeps 1 s keyframes and clamps fps through `capture::normalize_fps` (24 to 240, 60 default). A software result is acceptable; a silent quality or feature downgrade is not.

## Overlay: gtk4-layer-shell, zero GL context

- The pill is a `gtk4-layer-shell` surface (`Layer.OVERLAY`, `KeyboardMode.NONE`), painted with **Cairo on the CPU**. The design rule is zero GL/Vulkan GPU context in the overlay: it must never contend with the recorder or the compositor for the GPU while a take runs.
- Do not add GL/GPU widgets, `GtkGLArea`, shader-based widgets, or WebKit/Electron content to the overlay. Draw custom shapes in Cairo (`glass.rs`, `draw_pill_backdrop`). Pixels outside a silhouette stay at alpha 0 so Hyprland's `ignore_alpha` blur clips to it.
- The launcher `bin/reaper` (`exec_overlay`) defaults `GSK_RENDERER=cairo`. It switches to `gl` only on Intel/AMD render nodes it can open (setting `DRI_PRIME`), and `REAPER_OVERLAY_CAIRO=1` forces Cairo. Any change here must keep Cairo the default and the NVIDIA path on Cairo. The README also names `GDK_DISABLE=gl:vulkan`; that string is not set anywhere in the code today. If you touch renderer selection, reconcile the README, this file and `bin/reaper`.
- Use `set_input_region` so empty parts of the surface pass clicks through. Namespaces are `reaper-(pill|toast|pin|pins-tray|annotate|scroll|glass)`; the Hyprland layer rules match on them, so do not rename them.
- Colours and radii come from `tokens_gen.rs` (generated) and `theme.css`; never hardcode.
- Mic VU uses PipeWire (`pw-cat`), not the GPU. Pill hiding is handled by `park.rs`.

## Studio (React 19 + Tailwind 4)

- Components: shadcn `base-nova` on **Base UI** (`@base-ui/react`), with **Animate UI** wrappers for motion. Primitives live in `src/components/ui/`. Add new ones through the shadcn CLI (`components.json`), then read the downloaded code before keeping it (downloaded code is untrusted).
- Styling: Tailwind 4 utilities against the token-generated theme. Custom classes go in `src/styles/app.css` (or as `@utility`), with contracts in `.oxlintrc.json`. No arbitrary hex or px values for anything a token names. The CSS literal ratchet (`bun run tokens:check`, `tokens/ratchet-baseline.json`) only goes down.
- **Tokens:** edit `tokens/design-tokens.json`, run `bun run tokens:gen`. It regenerates `src/styles/tokens.css`, `site/app/tokens.css`, `tokens/overlay-tokens.css` and `crates/reaper-overlay/src/tokens_gen.rs`. Never hand-edit generated files.
- State: React hooks in `src/hooks/`, pure logic in `src/lib/` with `bun test` coverage in `tests/`. Components do not fetch directly; they go through `src/lib/bridge.ts` and hooks. Saves go through `saveQueue.ts` (ordered, CAS-aware).
- Keep the React Compiler-friendly style that React Doctor enforces: no setState in effects for derived data, stable keys, exhaustive deps (error), no `any` (error), no `react/no-danger`, `console` only `warn`/`error`.
- Keyboard shortcuts and the `?` sheet are driven by `src/lib/keymap.ts` and `src/lib/tours.ts`. Add a shortcut there, not in a component `onKeyDown`, and respect `keyScope.ts`.
- **Base UI menus:** labels must sit inside `DropdownMenuGroup`/`RadioGroup` (a stray label crashed the app once). Open every menu you add in headless Chrome. The app has an `ErrorBoundary`; do not rely on it.
- Every surface must survive worst-case data: `?data=worst|empty|one|huge` on any dev port except 1420 (`src/lib/worstCase.ts`, dev only).

## Testing and verification rules

- **The live desktop is the owner's.** Never launch the pill, overlay, Quick Annotate, a recording or the Studio on it. Never type, move the pointer or play media. Use headless Chrome (`playwright-core`, `/usr/bin/google-chrome-stable`) against `bunx vite --port <free> --strictPort --host 127.0.0.1`. Any port except 1420 runs on sample data.
- Real save paths go through an isolated bridge: set `HOME`, `XDG_RUNTIME_DIR`, `REAPER_DATA_DIR`, `REAPER_BRIDGE_PORT=<free>`, `REAPER_DIST_DIR`, and mint a code with `POST /api/auth/code`. Never touch the real data dir or port 1421.
- Prove behaviour with an assertion on the thing that changed (golden fixture, decoded frames, byte-identical recovery), not by only seeing the gate pass. Parity tests: `scene-golden`, `formats`, `shot-parity`, `camera_sync_markers_align_on_gpu_and_ffmpeg_exports`.
- The Electron shell (`electron/`) is a thin host: port 1421 by default, `REAPER_ALLOW_DEV_ORIGIN=1` only for `reaper studio --dev`, VA-API decode switches opt-in via `REAPER_VAAPI_DECODE=1`.
- Commit only on your own branch, small focused commits. Do not edit the main checkout if another agent owns it (see `docs/HANDOFF.md` §2).
