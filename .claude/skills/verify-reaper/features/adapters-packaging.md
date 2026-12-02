# Bridge API, Adapters & Packaging

## User Behavior
`reaper-bridge` serves authenticated Studio + media endpoints with isolated control workers, cross-process CAS safety, confined `/api/reveal`, and non-overwriting PNG exports; `reaper-studio setup` works cleanly on vanilla Hyprland, Kuwai, Omarchy, HyDE, and Waybar.

## How to Drive
- `bun run scripts/verify-bridge-contract.ts`
- `shellcheck -x bin/reaper bin/reaper-gate adapters/omarchy/theme-hook.sh packaging/flatpak/reaper-studio-flatpak.sh packaging/appimage/build-appimage.sh`
- `./bin/reaper setup hyprland --dry-run && ./bin/reaper setup auto --dry-run`

## Expected Evidence
- Real ephemeral `reaper-bridge` passes `GET /api/health`, `HEAD /`, `HEAD /favicon.svg`, one-time auth code replay rejection, Origin/CSRF protection, CAS `409 Conflict`, `/api/reveal` symlink rejection, and `/api/export/png` magic + collision suffixing.
- Symlink-managed Kuwai systemd units and `.desktop` files are never overwritten by `reaper-studio install`.

## Failure Signals
- `HEAD /` returning 401/405, PNG export clobbering an existing file, or symlink clobbering during install.
