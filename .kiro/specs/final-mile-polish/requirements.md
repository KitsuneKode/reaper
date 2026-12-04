# Final-mile polish for the public alpha: requirements

## Introduction

Three small fixes before the public alpha: README commands match the real CLI, the site Install section shows the real install path, and environment errors name the missing capability in plain language.

The CLI is the shell launcher `bin/reaper`; there are no clap definitions. Its dispatch (`case "$cmd"`) and `shot_cmd`, `scroll_shot_cmd`, `install_cmd`, `open_studio` are the source of truth. Package names come from `packaging/PKGBUILD`.

## Requirements

### 1. README quickstart accuracy

**User story:** As a new Arch or Omarchy user, I want to paste the Quick Start and have it work.

1. WHEN a README command invokes `bin/reaper`, THEN the subcommand and flags SHALL exist in the `bin/reaper` dispatch.
2. WHEN the README lists a pacman command, THEN every name SHALL be a real Arch package and SHALL cover the tools `reaper doctor` checks and `packaging/PKGBUILD` depends on.
3. IF the README describes a feature that the product removed (`frame.fit`, "Fill"), THEN it SHALL use the current term (`frame.reframe: "follow"`).
4. IF the README names an environment variable that no code sets, THEN the README SHALL drop it or describe only what `bin/reaper` does.
5. WHEN the README states exit codes, THEN they SHALL match `docs/product` invariants: `0`, `3`, `1`.

### 2. Site Install section

**User story:** As a visitor, I want to see the way I can really install Reaper.

1. WHEN the Install section lists steps, THEN each step SHALL match the README Quick Start and `packaging/PKGBUILD` (source build, `bin/reaper install`).
2. IF a distribution channel (AUR, AppImage, Flatpak) is not published, THEN the section SHALL NOT present it as available.
3. WHEN the section shows a command, THEN it SHALL be copyable and use the same flags as `bin/reaper`.
4. The section SHALL follow the design-craft site rules (tokens, no AI tells).

### 3. Environment error messages

**User story:** As a user on an unsupported setup, I want the error to say what is missing.

1. IF `reaper` runs outside Hyprland (no `HYPRLAND_INSTANCE_SIGNATURE` or no `.socket.sock`), THEN the message SHALL say that Hyprland is required for window geometry and cursor telemetry, and name what still works.
2. IF no `/dev/dri/renderD*` node or no usable Vulkan device exists, THEN the message SHALL say the GPU compositor is unavailable and that export can use the ffmpeg fallback, naming effects it cannot draw.
3. WHEN `reaper-render` exits 3, THEN the bridge SHALL surface the capability name, not a raw exit code.
4. IF a required tool is missing (`gpu-screen-recorder`, `grim`, `slurp`), THEN the message SHALL name the tool and its pacman package.
5. Messages SHALL be sentence case, plain, no exclamation marks. `reaper-overlay` SHALL NOT be changed.
