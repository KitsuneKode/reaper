# Reaper handoff

Everything an agent needs to pick up Reaper work without losing context.
Written 2026-12-03. Read this, then `docs/DESIGN-BRIEF.md` and `docs/FORMATS.md`.

## 1. What Reaper is

A Linux/Hyprland screen recorder, screenshot tool and launch-video studio.

| Part | Where | What |
|---|---|---|
| Capture | `crates/reaper-core/src/capture.rs` | gpu-screen-recorder per track (screen, mic, system), V4L2 webcam via ffmpeg, Hyprland cursor/click/key telemetry, crash recovery, orphan reclaim |
| Projects | `crates/reaper-core/src/project.rs` | JSON projects with CAS revisions, `owned_media_path` / `confine_user_file` confinement |
| Export | `crates/reaper-core/src/export.rs` | dispatch to the GPU renderer, ffmpeg fallback |
| GPU render | `crates/reaper-render` | Vulkan (wgpu) compositor + NVENC, golden/parity tests |
| Motion | `crates/reaper-scene` | springs, EDL/time maps, zoom camera, follow-reframe crop track |
| Audio | `crates/reaper-audio` | RNNoise, EBU R128, multitrack mix, output-clock voice-over, music ducking |
| Bridge | `crates/reaper-bridge` | 127.0.0.1 HTTP API + SSE, token + one-time code, lanes (control, heavy, media, events, upload) |
| Overlay | `crates/reaper-overlay` | gtk4-layer-shell pill, freeze-frame screenshot, Quick Annotate, pins, toasts |
| MCP | `crates/reaper-mcp` | stdio MCP for agents |
| Studio | `src/` | React 19 + Vite + Tailwind 4, shadcn base-nova (Base UI) + Animate UI, Electron shell in `electron/` |
| Kuwai glue | `~/Projects/rice` | hypr/kuwai/binds.lua (Super+K family, reaper_keys.lua telemetry), rules.lua, systemd/reaper-bridge.service |

## 2. Branches and worktrees (all under `~/Projects/reaper/.worktrees/`)

| Worktree | Branch | State |
|---|---|---|
| `integrate` | `integrate/redesign` | Everything done so far (redesign, voice-over, formats, watermark, perf, tours, crash fix). Source of truth until it lands. |
| `landing` | `land/redesign-on-main` | Merging main `8ea5a3d` (transitions, captions, RangeBlock range editor, mic VU, scroll HUD) into `integrate`. When done, also merge `integrate/redesign` again to pick up `79b08f2` (mic-picker crash fix + error boundary) and this file. Then main fast-forwards to it. |
| `backend-p0`, `redesign`, `formats`, `narration` | merged | Done; keep for history. |
| `design-brief` | `docs/design-brief` | The brief; now also copied to `docs/DESIGN-BRIEF.md` here. |

| `reconcile` | `land/reconcile` | `land/redesign-on-main` + the Gemini audit batch (`wip/main-gemini-batch`, snapshotted from the main checkout's uncommitted files) + `feat/engine` (webcam clock map). Replaces `landing` as the branch main fast-forwards to. |

### Reconciliation of the Gemini batch (2026-12-03)

The batch and the redesign line built five features twice. One design was kept for each;
the other's real fixes were ported into it and the rest deleted.

| Feature | Kept | Ported from the other line | Removed |
|---|---|---|---|
| Vertical reframing | `frame.reframe: "follow"` (one `ReframeTrack` for preview, GPU and fallback, dead zone, spring, golden fixture) | nothing (the batch's crop had no dead zone or spring and no fallback) | `frame.fit`, `FRAME_FITS`, the Framing "Fill" control, `cover_fill` uniform, `screen_cover_factor` in the shader. Projects saved with `fit: "fill"` open as `reframe: "follow"` (`FrameStyleWire` in Rust, `migrateFrameFit` in `presets.ts`). |
| Aspect presets | `format.rs` / `format.ts` base canvases + `export_layout`, format presets (YouTube 1440p/4K via `canvas_height`) | 21:9 (2560×1080) and 4:3 (1440×1080) aspects; a fixed aspect with no format now exports at the recording's own resolution class (1440p take → 1440p canvas, up to 4K, capped by `max_height`): `export_out_height` / `exportOutHeight`, used by both exporters and the size label | the batch's `resolve_canvas_dims` scaling and its second `output_geometry` (the redesign had already moved both exporters to `format::export_layout`) |
| Captions | main's caption styles + the redesign's safe-area/mark placement in all three renderers | two-line wrap and the `bold` preset (preview, GPU), canvas-relative font size `30 × max(min(out)/1080, frame h/1080)` in preview, GPU **and** the libass fallback (fallback box height and `bold` outline too) | nothing |
| Webcam sync | `feat/engine`'s `CameraSync` clock map: `camera_rec.rs` ends an ffmpeg segment on pause and starts one on resume (never SIGSTOP), each segment's first frame from ffmpeg's wall-clock `start:`; `reaper_scene::{camera_time_ms, camera_runs, FramePlan}` used by the GPU export, the fallback and (`src/lib/cameraSync.ts`) the preview | the batch's VA-API webcam encode (non-NVIDIA render node + `LIBVA_DRIVER_NAME`, chosen once per take, libx264 if it fails within 80 ms); the batch's "keep `camera_sync` from the stored project when a client save omits it" (bridge) | `webcam_offset_ms` (spawn-time offset that ignored pauses) and its decoder/preview paths. It is still read: loading folds it into a one-segment `camera_sync` (`VideoProject::fold_legacy_camera_offset`, via `ReaperProjectWire`) and it is never written. |
| Peaks streaming | the batch's 64 KB streaming `generate_audio_peaks` | — | — (HANDOFF §5.4 builds on it) |

Kept from the batch without change in design: pill drag/multi-monitor, slurp in the overlay
thread, keyint/FPS clamps, eDP-1 double scaling, cursor_baked_in detection, click
attribution, monitor `first_frame_offset_ms` and `logical_width/height`, hybrid Intel+NVIDIA
VA-API, audio limiter/aresample/crossfade, auto-zoom cluster trimming, ai_cut fixes, 10-bit
decode, bridge hardening (CSP + Referrer-Policy on HTML next to the redesign's
Cache-Control, persisted secret, Host check, Range suffix, record/export exclusion, new
routes), MCP tools/resources/prompts (the vertical-short prompt now sets `reframe: "follow"`
and a format), 409 rebase / 401 reauth, redaction before crop, CommandMenu search, the
Electron VA-API switches (merged with the redesign's GPU rasterization switches). The
fallback refuses projects with monitor switches up front (it cannot render them); the
batch's refusal of every fixed aspect was dropped because the fallback renders formats.
Shader: the batch's "bicubic unless 1:1" sampling was kept, rewritten against the reframe
view rect.

Coordinator review fixes folded into the merge: Electron's VA-API decode switches
(`VaapiVideoDecodeLinuxGL`, `ignore-gpu-blocklist`) are opt-in with `REAPER_VAAPI_DECODE=1`
(hybrid laptops with `LIBVA_DRIVER_NAME=nvidia`); the Hyprland template's per-click
`bindn … reaper click` lines are commented out (opt-in: each click forks the CLI);
`reaper studio --dev` exports `REAPER_ALLOW_DEV_ORIGIN=1` before starting a bridge (a
running service needs it in its own environment); MCP decodes chunked bodies as bytes
(a chunk boundary inside a UTF-8 character panicked); `render-frame` writes the still to a
swept private temp file (`reaper-frame-*`) instead of the media folder and says
`composited: false` (it is the raw source; a composited still needs the shared render
plan, §5.3); demo scripts delete the `<id>-demo-*.kcap.json` they replace; deleting a
project also removes its voice-over takes, backdrop image and in-folder music unless
another project uses them (`video_media_paths`). The libass fallback lets two-line
captions grow away from their anchor (bottom captions grow up), so `lift_clear_of` still
holds with the one-line box it computes.

The main checkout `~/Projects/reaper` belongs to another agent (it may have uncommitted overlay files). Never edit it; never merge into it yourself unless your task says so.

## 3. Rules that came from real failures

- **The live desktop is the owner's.** Never launch the pill, overlay, Quick Annotate, a recording or the studio on it; never type, move the pointer or play media. Use headless Chrome (`playwright-core` in `node_modules`, `/usr/bin/google-chrome-stable`) against `bunx vite --port <free> --strictPort --host 127.0.0.1`. Any port except 1420 runs on sample data; `?data=worst|empty|one|huge` gives worst-case fixtures (dev only).
- **Real save paths** go through an isolated bridge: `env HOME=$E/home XDG_RUNTIME_DIR=$E/run REAPER_DATA_DIR=$E/data REAPER_BRIDGE_PORT=<free> REAPER_DIST_DIR=$PWD/dist ./target/debug/reaper-bridge`, mint a code with `POST /api/auth/code` (token in `$E/run/reaper/bridge.token`), open `/?code=…`. Never the real data dir or port 1421.
- **`/tmp` is near its per-user quota.** Put temp files, screenshots and `TMPDIR` under `~/.cache/<task>`.
- **The gate is the bar:** `TMPDIR=~/.cache/<task>/tmp bin/reaper-gate` (cargo fmt/clippy/tests, bun test, tsc, oxfmt, oxlint with @shadcn/lint, token ratchet, React Doctor must be 100/100, shellcheck).
- **Design tokens:** edit `tokens/design-tokens.json`, run `bun run tokens:gen`; never hardcode colours/sizes the tokens name; custom classes go in `src/styles/app.css` (or `@utility`) with contracts in `.oxlintrc.json`.
- **Base UI menus:** labels must sit inside `DropdownMenuGroup`/`RadioGroup` (a label outside crashed the app once). The studio has an error boundary; still test every menu you add by opening it headlessly.
- **Downloaded code is untrusted:** read it before using it; fetch through the T3 browser if a registry rate-limits curl.
- Commit only on your own branch; small focused commits.

## 4. Design language (already shipped)

Raised keys (`key key-solid|soft|line|accent|danger`), indigo accent for state only, Geist + Geist Mono with weights 400/500, inset panels instead of dividers, no borders inside borders, Animate UI motion on every primitive (exits faster than entrances, transform/opacity, reduced motion respected), shadcn sidebar, dev worst-case data, tours and a `?` shortcut sheet driven by `src/lib/keymap.ts` and `src/lib/tours.ts`. Full detail: `docs/DESIGN-BRIEF.md` (Kobra raise shadows, Volkan palettes, Ruben Hume gradients, Oliur greys, fonts).

## 5. Remaining work, in order

1. **Land on main** (in progress, `landing` worktree).
2. **Webcam sync.** Done on `reconcile` (2026-12-03). One clock map, `reaper_scene::CameraSync` (first-frame time per camera segment, pauses as discontinuities, versioned; legacy `webcam_offset_ms` folds into a one-segment map on load), drives capture (`camera_rec.rs`: a pause ends an ffmpeg segment, `-ts mono2abs` so ffmpeg's `start:` is the first frame's wall-clock time, resume waits for the previous segment to release the device, the input mode is negotiated from `-list_formats all` instead of a fixed MJPEG 720p, so v4l2loopback and raw-only cameras work), the GPU export (`camera_runs` → `CameraFeed`), the fallback (`PlannedRead` per run) and the studio. The studio plays a **packed preview** (`preview.rs`: the screen with the camera beside it, the camera laid on the screen clock by the same `camera_runs`, NVENC → VA-API → x264), built after the proxy and on demand (`POST /api/projects/{id}/preview` for older takes), and draws both regions from one `VideoFrame` per paint, so screen and camera can't drift apart. Proof: `preview::tests::packed_preview_…` decodes every frame of a packed file with time codes; `reaper-render` `camera_sync_markers_align_on_gpu_and_ffmpeg_exports` (flash + tone, 400 ms late start, two pauses, a cut, a 2× ramp): camera vs screen worst 0.0 ms on GPU and ffmpeg, tone worst 18.7 ms (inside one 30 fps frame). Studio, painted canvas frames, 60 fps screen + 30 fps camera, same edits, headless Chrome under load: two video elements p95 34 ms, max 100–3799 ms (seek jumps at the cut and ramp); packed p95 0 ms, max 33 ms (one tie at a frame boundary). Two ffmpeg traps found on the way: `overlay` in its default sync mode paired the camera one frame late after a segment that starts between frames (17 % of frames), fixed with `ts_sync_mode=nearest` in the preview and the fallback (needs ffmpeg ≥ 6.1); and two `drawImage` calls on one playing `<video>` can catch two different frames. Left: a monitor-switch take still draws its monitors from separate elements; live preview of a camera with no recorded file is unchanged.
2a. **Crash and power-loss proofing** (started on `reconcile` 2026-12-03, from the capture-engine review). Done: recovery is create-only (`project::create_project`): a take whose project was committed before the crash is never rewritten, only its journal is retired and the camera parts the project doesn't use are removed; the take journal (`<id>.active.json`) is written durably before the recorder spawns and rewritten after the spawn, at the end of start, and on every pause and resume, and lists the primary and every extra monitor track, the camera's parts with their logs and pauses, and each process as pid + start time + boot id (PID reuse, a reboot or another program never match); recovery holds a data-root lock (`media/.recovery.lock`), only signals a recorder whose identity matches and whose own bridge is gone, remuxes every track up to its last whole packet and checks that the tail decodes (trimming 1 s, then 3 s, if not), rebuilds the camera clock map from the journalled parts, and moves anything unreadable to `media/quarantine/` instead of deleting it; the camera join is validated (joined length within 100 ms + 40 ms per part of the parts) before it replaces anything, parts and logs are removed only after the project save, and a failed join keeps the parts in `camera_parts` (server-owned; the post-capture job joins them later); `delete_project` also removes the project's extracted frames; `reaper install` restarts an idle bridge (not while recording or exporting). Tests: `recovery_never_overwrites_a_committed_take` (recover twice, byte-identical project), `recovery_salvages_every_journalled_track_once`, `recovery_trims_a_truncated_take_and_quarantines_what_it_cannot_read` (hybrid fMP4 with its last 11 KB cut), `a_failed_camera_join_keeps_every_part_for_a_later_join`. (6) done: a take is published as `starting` (elapsed 0) until the screen's first-frame stamp exists and each extra monitor and the camera (ffmpeg's logged first-frame time) have shown a frame, or have had 5 s to; the pill keeps `recording: true`, so it needs no change. A take is active, and so stoppable, while a portal permission dialog is still open; stopping one before its first frame says so and removes its frameless files. (7) done: the bridge ticks `status()` every second, so supervision no longer depends on a client polling. An extra monitor whose recorder dies is stamped `lost_at_ms` (take clock, journalled, kept in its `MonitorTrack`; its log's last line goes to the bridge log), and the take goes on. A camera whose ffmpeg dies is restarted as a new segment (at most every 2 s, not while the device is gone), so the gap is empty on its clock map; camera segments flush every packet (`-flush_packets 1`), so a crash keeps what was captured. At stop an extra track is kept only if it probes as video or salvages, otherwise it is quarantined (it used to be kept at > 1 KiB). Not yet: the exporters and the studio do not read `lost_at_ms` (the track just ends there); "last progress" (file growth) feeds item 8. (8) done: a take does not start with under 2 GB free, and stops itself, finalized as a normal stop, when free space falls to 512 MB (checked every supervision tick). A stopping recorder (screen, each monitor, each camera segment) is killed only after 5 s (camera 3 s) without its file changing in size or time, or at 2 min (camera 1 min), so a muxer finalizing a long take is never cut off; it used to be killed at 2.5 s. The telemetry path is published only after its write succeeds. A failed project save keeps the journal, so the take is recovered at the next start. Not yet: quota limits (EDQUOT) are invisible to statvfs, so a quota-limited disk still ends the take through the recorder's own failure, which recovery handles; the reason for an automatic stop is only in the bridge log (surfacing it needs a status field, best added with feat/pill-monitors); time left across all tracks; telemetry checkpoints during the take. Left, in order: (9) done: cursor samples, clicks, keystrokes and monitor switches carry a `CLOCK_MONOTONIC` stamp and are placed against the primary's monotonic first-frame stamp (gsr's `-write-first-frame-ts`), so an NTP step or a clock change during a take no longer moves them; without a first-frame stamp they fall back to the wall clock as before. Not yet: the camera is still placed by ffmpeg's wall-clock `start:` line; (10) admission done: one bridge lock is held for a whole recording start and while an export claims its slot, and an export is refused while a take is recording or starting (it used to check only `recording`, which is false while starting, and the start checked exports before a start of several seconds). An export asked for during a start is refused at once rather than waiting through a region selection. Still open: throttle the previous take's proxy while recording; (11) done: while a take records a named microphone, `/api/audio/level` meters that node (pw-cat is restarted on the new target without the failure back-off) and reads its mute and volume through `pactl`; otherwise it takes `?device=<node name>` (node names only) and falls back to the default source. The pill does not send `device=` yet (reaper-overlay is frozen), so before a take it still shows the default source; (12) done: while a take records, the bridge holds a logind delay inhibitor (`systemd-inhibit --what=sleep --mode=delay`) and watches `PrepareForSleep` (`gdbus monitor --system`); before sleep it pauses the take, journals it, fsyncs every track and camera part, then lets the machine sleep. The take stays paused after waking, and the inhibitor is taken again. Both helpers run only while recording. Not yet: a portal (screen-cast) session may not survive the suspend, and nothing tells the user that the take was paused for sleep; (13) done: `capture::normalize_fps` (24 to 240, 60 when unset) is applied once when a take or replay starts and by every gsr argument builder, so the project's `fps` is the rate the recorders were given (the project used to keep the raw request while the primary was clamped to 24–240 and replay to 30–240); a recovered take's journal fps goes through it too; (14) done: ids are 16 hex digits (64 bits; they were 10). A take claims its name before anything is written by creating its journal exclusively (`O_EXCL`, retried with a new id if the name or its video exists), so two starts or two bridges on one data folder never share a take's files; a start that gives up before journalling removes the empty claim. Extra monitors whose names clean to the same file stem are numbered (`DP_1`, `DP_1-2`). Not done: takes still live flat in `media/` rather than in a directory each; the exclusive claim gives the same protection without moving recovery, the sweep and owned-path checks to a new layout. Then the capture stats feed and the soak harness (private compositor + PipeWire + v4l2loopback; frame-ID/flash/tone; 10 min and nightly 2 h gates), and the rest of the end-to-end kill tests. Kill tests done: `a_take_killed_at_any_commit_point_recovers_the_same_project_twice` records a take (fragmented primary, an extra monitor, a live camera, telemetry) in a child process with its own data and runtime folders, SIGKILLs it at each of nine stop steps (`before-stop` with the recorders still running, `recorders-stopped`, `telemetry-written`, `camera-joined`, `project-saved`, `camera-leftovers-removed`, `journal-retired`, `saved-marker`, `returned`), then SIGKILLs a bridge-style recovery (`reclaim_live`) of a copy at each of its five steps (`recovery-primary-salvaged`, `-camera-assembled`, `-monitors-salvaged`, `-project-created`, `-leftovers-removed`) or lets it finish, and restarts twice more. Each of the 54 cases must leave byte-identical data after the last two restarts, one project with both monitor tracks and the camera, every referenced file playable, no journal and nothing quarantined; a recovery cut must actually be reached whenever the take was not yet saved. Kill points are `capture::commit_point` (a no-op outside tests). Under load (other gates running) it found a real recovery bug: the tail-decode check (`camera_rec::tail_decodes`) sent the frames to the null output rounded to 30 fps, so a camera that had stamped two frames a tick apart (what a busy machine does) made the muxer complain, the check read that as damage, and recovery quarantined a good camera. The check now keeps each frame's own timestamp, and `recovery_keeps_a_camera_recorded_on_a_busy_machine` builds such a camera (and checks that the old rounding still complains about it). Still open there: recovery does not wait for a camera ffmpeg that is still finalizing after the bridge died (the journal has no camera pid); salvage's trims cover a half-written tail, but a recovery that waits for the file to go quiet would be cleaner. Not yet killed end to end: a mic or monitor unplug on real devices, a disk that fills, a real suspend; those have unit tests only.
3. **Fallback export parity.** Done on `feat/engine` (de1ae56, merged into `reconcile`): one `RenderPlan` (`render_plan.rs`) drives both exporters; the fallback draws Follow zooms through `crop@view`, the browser bar and the cursor (`cursor_paint.rs`); reaper-render exits 3 without a usable GPU, and the fallback renders only what it can draw (`fallback_gaps`) or what the person agreed to in "Export without the GPU?". The fallback camera overlay keeps `ts_sync_mode=nearest`.
3a. **Render parity from the Neon review.** Done on `feat/engine`: HUD and captions fade with the scene (03c1683); the webcam shadow, rim and edge margin scale by the layout's output-per-preview pixel scale (d77a41d); the preview draws `webcam.bg_blur` and the static layer cache keys on format and output geometry (a3c2403). The overlapping versions written on `reconcile` were dropped in the merge in favour of these. Kept from `reconcile`: every monitor track gets a scrubbing proxy (H.264 4:2:0, no B-frames, a keyframe every half second, ≤ 720 lines, moov first; NVENC → VA-API → x264), run on the engine's separate proxy job after the main proxy, followed by the camera join and the packed preview; poster and peaks run on their own job.
3b. **Studio playback pass.** Done on `feat/engine` (c8384ef): hold-to-speed multiplies the ramp speed, reverse follows ramps, the voice-over mix nudges before it reseeks, monitors go through `monitorTrackMs`. Left: undo `patchKey` coalescing; the flash when the proxy replaces the original.
4. **Long takes.** Done on `feat/engine`: the mix streams in 4096-frame blocks with DSP state kept across blocks (c13869c; mix RSS 992 MB → 6 MB at 15 min), peaks stream through `PeakRuns` (c89ede7; 44 MB → 4 MB at 45 min), the proxy has its own job. The Gemini batch's music loop crossfade (50 ms equal-power blend of the track's end into the start of every repeat, at most a quarter of the track) and the 1.5 s linear music fade-out are back in the streamed mix: `MusicLoop` keeps the first pass's last 50 ms (19 KB) and `music_end_fade` works by output position, so peak RSS is unchanged (15 min take with looped, ducked music: 52.96 MB before, 52.99 MB after; 52.9 / 53.3 / 53.0 MB at 1 / 5 / 15 min). The whole-buffer reference uses the same two functions, and the streamed mix still matches it sample for sample. Note the seam replays the track's last 50 ms under the start rather than overlapping the end, as the Gemini version did; a true overlap would need the track length before the first pass ends.
5. **Small items.** Done on `feat/engine` (86bb1b2, 3cc5621): voice-over take trim handles; `DELETE /api/media/voiceover` for discarded takes; a 15 s upload read timeout; cached capabilities. The startup sweep removes only take files whose project is gone and that have no recovery journal (`<id>.active.json`); a take of a project that still exists is never swept, because the Studio may hold it for a retry (the engine's first version also swept takes unused for 30 days). Left: keyboard equivalents for range start edges.
6. **Quick Annotate** (only when the overlay files are free on main): staged, journalled saves so an interrupted redaction never leaves an unredacted copy; solid redaction by default (blur/pixelate as looks); keyboard and touch resize with larger handles and cycling overlapping marks; one-step text editing; Copy/Save/Pin/Open-in-Studio with distinct outcomes; restyle on generated GTK equivalents of the raised-key tokens.
7. **Brand:** logo, mark, app icon, named colours, brand book page (Codex).
8. **Landing page:** Next.js + shadcn + Motion site (Claude-2).

## 6. What to borrow from competitors

Patterns only; never copy code or assets.

**Screen Studio** (the closest competitor)
- Automatic zooms on clicks with spring motion, cursor smoothing, larger cursor, motion blur, cursor hidden when idle. *Have most; add motion blur on cursor and pan.*
- Auto speed-up of typing and idle stretches (detect from key telemetry and stillness, apply as speed ramps). *Missing; high value.*
- Camera layouts that switch per segment (bubble, side, full). *Have keyframes; make switching one click on the timeline.*
- Presets that remember the whole look (backdrop, padding, cursor, camera) and apply to new takes. *Add "Make this the default look".*
- Instant share: copy a file, a link, drag out. *Have copy file; add drag-out of the export.*

**CapCut**
- Auto captions with animated styles (word-by-word highlight, presets). *Have captions + styling; add word highlight presets.*
- A magnetic main track: removing a clip closes the gap; snapping to playhead, clips, markers. *Add snapping and ripple to the range editor.*
- Keyframes on any property with easing, editable on the timeline. *Generalise zoom keyframes.*
- Transition and text libraries previewed on hover. *Make transitions a small library with live hover preview.*
- Beat/marker sync for music cuts; voice enhance; silence cut. *Have silence cut and denoise; add markers from music beats.*
- Aspect switch with auto-reframe. *Shipped (Follow).*

**DaVinci Resolve** (architecture)
- A render queue: exports are jobs with progress, cancel, retry, history. *Have SSE progress; add a queue and history.*
- Proxy / optimized media and a smart render cache for heavy effects. *Have proxies; add a cache for rendered segments.*
- A real audio mixer (Fairlight-lite): per-track gain, mute/solo, meters, EQ/compressor, buses. *Have mute/solo for voice-over; extend to every track with meters.*
- Markers with notes, project snapshots and autosave versions. *Add snapshots on export and named versions.*
- Edit page discipline: J/K/L, I/O, blade, ripple/roll trims, keyboard-first. *Have J/K/L, I/O; add blade and ripple.*

**Architecture principles to keep**
- One render plan shared by preview, GPU export and fallback (no drift).
- One clock map (source ↔ output) used everywhere audio and video are placed.
- Asset table with typed tracks (screen, camera, mic, system, narration, music, captions) carrying stream index, first PTS, clock offset and discontinuities.
- Every long job is a cancellable, reapable job with progress over SSE.
- Every surface tested with worst-case data and opened headlessly in CI.
