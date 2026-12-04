# Final-mile polish: tasks

- [x] 1. Verify README against the CLI and fix drift
  - [x] 1.1 Read `bin/reaper` dispatch and helpers; list every README command
  - [x] 1.2 Check pacman package names against `PKGBUILD` and `doctor_cmd`
  - [x] 1.3 Fix drift in `README.md` (see findings below)
  - Findings fixed:
    - `wl-copy` is a binary, not a package: now `wl-clipboard`
    - `tesseract` and `pipewire` (PKGBUILD depends, `doctor` checks) were missing from the install line
    - `GDK_DISABLE=gl:vulkan` is set nowhere; removed (README, tech.md and `bin/reaper` now agree: `GSK_RENDERER=cairo` default)
    - `fit` / `fill` framing was removed from the product; now `frame.reframe: "follow"`
  - _Requirements: 1.1 to 1.5_

- [ ] 2. Site Install section
  - [ ] 2.1 Read the current Install component in `site/`
  - [ ] 2.2 Replace content with the real source-build and `reaper install` path
  - [ ] 2.3 Remove channels that are not published
  - [ ] 2.4 Check dark, light and narrow in headless Chrome
  - _Requirements: 2.1 to 2.4_

- [ ] 3. Capability error messages
  - [ ] 3.1 Add `reaper-core/src/capability.rs` with messages and unit tests
  - [ ] 3.2 Use it where Hyprland IPC and tool lookups fail
  - [ ] 3.3 Map `reaper-render` exit 3 to a named capability in `reaper-bridge`
  - [ ] 3.4 Align `doctor_cmd` wording in `bin/reaper`
  - [ ] 3.5 `cargo check`, `cargo test`, then `bin/reaper-gate`
  - _Requirements: 3.1 to 3.5_
