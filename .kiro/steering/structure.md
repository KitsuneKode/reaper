# Reaper: repository structure

## Top level

| Path | What lives there |
|---|---|
| `crates/` | Rust workspace (8 crates). See `tech.md` for boundaries. |
| `src/` | The React Studio (Vite entry `src/main.tsx`, root `App.tsx`). |
| `site/` | The marketing site: its own Next.js 16 + React 19 + Base UI + Motion project with its own `package.json`, `bun.lock`, `components.json`. Static export to `site/out`. |
| `electron/` | Thin desktop shell (`main.mjs`, `preload.cjs`). No app logic. |
| `tokens/` | Design source of truth: `design-tokens.json`, plus shared CSS (`key-utilities.css`, `plate-utility.css`), generated `overlay-tokens.css`, and `ratchet-baseline.json`. |
| `scripts/` | Bun/py tooling: `gen-tokens.ts`, `token-ratchet.ts`, `verify-bridge-contract.ts`, `shot-parity.ts`, `shot-bench.ts`, `e2e-voiceover.ts`, `gen-watermark.py`. |
| `tests/` | Bun tests for Studio logic (`*.test.ts`), `fixtures/` (golden JSON shared with Rust), `browser/` (shot-lab page), `perf/`. |
| `bin/` | Launchers and dev tools: `reaper` (CLI/launcher), `reaper-gate`, `reaper-rehearse`, `reaper-iphone-cam`. Shell scripts must pass shellcheck. |
| `adapters/` | Desktop integration templates: `hyprland`, `omarchy`, `hyde`, `waybar`. |
| `packaging/` | `PKGBUILD`, AppImage, Flatpak, `reaper.desktop`, `reaper-bridge.service`. |
| `brand/` | Logo SVGs, `BRAND.md` (named palette, clear space), app icon, social card, explorations. |
| `assets/` | Fonts (Geist, Knewave) and the "Shot on REAPER" watermark. |
| `docs/` | `HANDOFF.md`, `DESIGN-BRIEF.md`, `FORMATS.md`, `AGENT-API.md`, `ANNOTATIONS.md`, `MARKS.md`, `IPHONE-CAMERA.md`, `TROUBLESHOOTING.md`, `screenshots/`, `videos/`. |
| `.worktrees/` | Git worktrees for parallel branches. Do not edit another worktree's files. |
| `dist/`, `target/`, `node_modules/` | Build output, ignored. Never commit or hand-edit. |

## Where each concern lives

| Concern | Location |
|---|---|
| Recording (gsr per track, mic, system, multi-monitor) | `crates/reaper-core/src/capture.rs` |
| Webcam recording, segments, clock map | `camera_rec.rs`, `cameras.rs`; map in `reaper-scene/src/sync.rs`; preview in `src/lib/cameraSync.ts` |
| Hyprland IPC, cursor/click/key telemetry | `hypr.rs`, `telemetry.rs`, `keystroke_privacy.rs` |
| Project schema, CAS revisions, path confinement | `project.rs` |
| Formats, aspects, export layout | `format.rs` ↔ `src/lib/format.ts` ↔ `tests/fixtures/format-golden.json` |
| Shared render plan, cursor paint, fallback | `render_plan.rs`, `cursor_paint.rs`, `export.rs` |
| GPU compositor, shaders, encoders | `crates/reaper-render/src/` (`compositor.wgsl`, `encode.rs`) |
| Motion math (springs, zoom, reframe) | `crates/reaper-scene/src/lib.rs` ↔ `src/lib/spring.ts`, `reframe.ts` |
| Audio DSP and mixing | `crates/reaper-audio/src/` (`lib.rs`, `stream.rs`) |
| HTTP API, SSE, auth | `crates/reaper-bridge/src/main.rs`; client `src/lib/bridge.ts` |
| Agent interface | `crates/reaper-mcp`, `docs/AGENT-API.md` |
| Pill, Quick Annotate, pins, toasts | `crates/reaper-overlay/src/` (`main.rs`, `glass.rs`, `quick_annotate.rs`, `pins_tray.rs`, `toast.rs`, `park.rs`, `theme.css`) |
| Studio library (dashboard) | `src/components/dashboard/`, `Dashboard.tsx`, `src/hooks/useStudioLibrary.ts` |
| Video editor | `src/editor/VideoEditor.tsx` + `src/editor/video/` (stage, timeline, inspector, transport, export) |
| Screenshot editor | `src/editor/ScreenshotEditor.tsx` + `src/editor/screenshot/`; shared `annotations.ts`, `composite.ts`, `shotRender.ts`, `markSpec.ts` |
| UI primitives | `src/components/ui/` (shadcn/Base UI + Animate UI) |
| Motion constants | `src/lib/motionTokens.ts`, `motionFeatures.ts` (generated from tokens) |
| Shortcuts, tours | `src/lib/keymap.ts`, `src/lib/tours.ts` |
| Export queue and jobs | `src/lib/exportQueue*.ts`, `exportJobs.ts`, `useExportJobs.ts`, `ExportJobs.tsx` |
| Theme (dark/light) | `src/hooks/useAppearance.ts`, `src/styles/tokens.css` |

## Naming and organisation rules

**Rust**
- One concern per module, `snake_case.rs`, flat under `src/` of its crate. Add a module rather than growing `lib.rs`/`main.rs`; `reaper-overlay/src/main.rs` and `reaper-bridge/src/main.rs` are already too large, so new overlay or route logic goes in a new module.
- Tests live beside the code in `#[cfg(test)]`; cross-process or kill tests live in the crate that owns the behaviour. Name tests as sentences (`recovery_never_overwrites_a_committed_take`).
- Public items get a doc comment when the reason is not obvious from the name. Comments explain why, especially for ffmpeg/Wayland/driver workarounds; record the failure that caused them.
- A Rust type and its TypeScript twin keep the same field names (serde `snake_case` in project JSON). Change both, update the golden fixture, and run `scripts/verify-bridge-contract.ts`.

**TypeScript/React**
- Components: `PascalCase.tsx`, one exported component per file, colocated under the surface that owns it (`src/editor/video/`, `src/components/dashboard/`). Generic primitives go in `src/components/ui/` (kebab-case file names, shadcn style).
- Hooks: `src/hooks/useThing.ts` (`camelCase`, `use` prefix). Pure, framework-free logic: `src/lib/thing.ts` (`camelCase`), no React imports, covered by `tests/thing.test.ts`.
- Per-surface folders may hold `constants.ts`, `bindings.ts`, `types.ts`, `model.ts`; keep React out of those.
- Tests go in top-level `tests/`, named `<subject>.test.ts`, run by `bun test`. Add a test whenever a `src/lib` file changes behaviour.
- Imports: use the existing path conventions from `tsconfig.json`; do not create a barrel file just to shorten paths.
- Do not create a second source of truth. Colours, radii, durations, springs and eases come from `tokens/design-tokens.json`. Geometry constants shared with Rust come from a golden fixture.

**Docs and branches**
- Decisions, failures and open work go in `docs/HANDOFF.md`; user-facing guides get their own file in `docs/`. Update the doc in the same change that alters behaviour.
- New brand colours must be named in `brand/BRAND.md` and map to an existing token.
- Temporary files, screenshots and experiments go under `~/.cache/<task>`, never into the repo. Remove them when done.
