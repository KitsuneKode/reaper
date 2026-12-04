# Reaper: product

Reaper is a native Linux/Hyprland screen recorder, screenshot annotator and launch-video studio. It replaces the usual glue of `grim` + `slurp` + `satty` + `gpu-screen-recorder` + `kdenlive`/`ffmpeg` with one tool that goes from capture to a finished, social-ready video. Primary targets are Hyprland, Arch and Omarchy; the author's desktop config ("kuwai") lives outside this repo.

The closest competitor is Screen Studio. The goal is that result (spring-smoothed cursor, click-driven zooms, framed backdrops) on Linux, plus screenshot annotation, AI cut/captions and agent control.

## Who it serves

- Linux developers and indie makers who record product demos and launch videos.
- People who want a quick screenshot with annotation or redaction, no editor round-trip.
- AI agents driving edits and exports through the HTTP API (`docs/AGENT-API.md`) or the stdio MCP server (`reaper-mcp`).

## Three surfaces

1. **Pill and Quick Annotate** (`reaper-overlay`): a native gtk4-layer-shell floating pill, freeze-frame screenshot, annotate, pins, toasts, scroll-capture HUD. Idle it shows one record button and a grip; everything else is on hover or summon.
2. **Engine** (`reaper-core`, `reaper-scene`, `reaper-audio`, `reaper-render`, `reaper-bridge`): capture, telemetry, projects, GPU export, audio, and the local HTTP API.
3. **Studio** (`src/`, served by `reaper-bridge` or the Electron shell): library, video editor, screenshot editor. The marketing site is `site/`.

## Product invariants

Do not break these without an explicit decision from the owner.

- **One render plan.** Preview, GPU export and ffmpeg fallback consume the same plan (`render_plan.rs`, `format.rs` ported to `src/lib/format.ts`). Golden fixtures in `tests/fixtures/` pin the shared math. A feature that exists in only one renderer is not done.
- **One clock map.** Every place that puts audio or video on a timeline uses the same source-to-output time map (`reaper_scene` EDL/time maps, `CameraSync`). Never add a second offset (`webcam_offset_ms` was removed for this reason; it only survives as a load-time migration).
- **Local and private.** The bridge binds `127.0.0.1`, uses a token plus one-time code, checks `Host`, sets CSP. Nothing is uploaded. AI features (silence cut, whisper/voxtype captions, RNNoise) run locally. Keystroke capture goes through `keystroke_privacy.rs`.
- **Never lose a take.** Recording is crash and power-loss safe: a durable journal before the recorder spawns, create-only recovery, quarantine instead of delete, 2 GB free-space guard at start and a 512 MB auto-stop. Recovery must be idempotent (byte-identical on repeat). Any change to the stop/commit path needs the kill-point tests (`capture::commit_point`) to keep passing.
- **Redaction is real.** Redaction happens before crop and must never leave an unredacted copy if interrupted. Solid redaction is the default; blur and pixelate are looks, not security.
- **Non-destructive.** Projects are JSON with CAS revisions (409 rebase, 401 reauth). Source media is never rewritten. All user-supplied paths go through `owned_media_path` / `confine_user_file`.
- **The pill stays out of the frame.** It parks or hides itself during screenshots and same-monitor recordings. It is never in the recorded video.
- **Fallback is honest.** If the GPU path is unavailable, `reaper-render` exits 3. The ffmpeg fallback renders only what it can draw (`fallback_gaps`) or what the person agreed to in "Export without the GPU?". It never silently drops an effect.
- **Every long job is cancellable.** Exports, proxies, preview packing and peaks are jobs with progress over SSE, cancel, and reaping.
- **Accent means state.** The record-red dot is reserved for an active recording; neutral marks sit beside live capture controls.

## Design philosophy

Minimal craft. Concentric geometry, one surface per region, one accent used only for state, quiet motion, every state designed. Details and exact values are in `design-craft.md` and `docs/DESIGN-BRIEF.md`.

Show things when they are needed; nothing appears twice. Defaults should make a good-looking video with zero configuration (auto-zoom on clicks, cursor smoothing, a framed backdrop), and every default must be overridable.

## Product behaviour to preserve

- CLI exit codes: `pause`, `resume`, `toggle-pause`, `stop` return `0` on success, `3` when nothing is recording, `1` for other failures. Repeating `pause`/`resume` in the same state succeeds.
- Format presets (Reels, TikTok, Shorts, YouTube 1080p/1440p/4K, X, LinkedIn 1:1 / 4:5, Square, GitHub) come from one table (`format.rs`); see `docs/FORMATS.md`. A fixed aspect with no format exports at the recording's own resolution class, capped by `max_height`.
- Vertical reframing is `frame.reframe: "follow"` only. The old `frame.fit` / "Fill" control is gone; old projects migrate on load.
- Exports can carry the "Shot on REAPER" mark (Geist + Knewave, OFL credit in `docs/FORMATS.md`); it is a toggle, never forced.

## Where product direction is recorded

`docs/HANDOFF.md` is the running state: branches, reconciliation decisions, rules that came from real failures, and the ordered remaining-work list. Read it before starting feature work. Competitor patterns worth borrowing are in its section 6 (patterns only, never code or assets).
