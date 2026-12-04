# Final-mile polish: design

## Scope and boundaries

| Area | Files | Crate or surface |
|---|---|---|
| README | `README.md` | docs only |
| Site install | `site/` Install section component, `site/app/tokens.css` (generated, untouched) | site |
| Environment errors | `bin/reaper`, `crates/reaper-core` (error types), `crates/reaper-bridge` (surfacing) | core, bridge |

Frozen: `crates/reaper-overlay`. Dependencies stay downward: `core` errors do not know `render` or `bridge`.

## 1. README verification

`bin/reaper` is a bash launcher, so the source of truth is its `case "$cmd"` block and helper functions. Method: extract every `reaper ...` command and pacman name from the README, compare with the dispatch, `PKGBUILD` depends and `doctor_cmd` tools. Fix prose only; no code changes.

Findings are recorded in tasks.md when task 1 completes.

## 2. Site Install section

Read the current section, list what is actually shippable (source build, `bin/reaper install --prefix`, PKGBUILD in `packaging/`). Render the same commands as the README in a code block using the existing key utilities for the copy button. Remove unpublished channels. Check dark and light and narrow width in headless Chrome.

## 3. Capability errors

- A `Capability` enum in a new `reaper-core` module `capability.rs` (one concern per module): `Hyprland`, `GpuCompositor`, `Tool(&'static str)`. Each has `missing_message()` returning plain text with the fix.
- `reaper-core` checks `HYPRLAND_INSTANCE_SIGNATURE` and the socket path in `hypr.rs` callers; the error type is `thiserror`, no panics.
- `reaper-bridge` maps `reaper-render` exit 3 to a JSON error with the capability name; Studio shows it through the existing error path in `src/lib/bridge.ts`.
- `bin/reaper` `doctor_cmd` reuses the same wording for shell-level checks.
- Tests: unit tests in `capability.rs` for each message; a bridge test for exit 3 mapping. No GPU or Hyprland needed.

## Verification

`TMPDIR=~/.cache/final-mile-polish/tmp bin/reaper-gate` once all tasks land. Never launch the overlay or recording on the live desktop.
