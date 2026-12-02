# Reaper Feature Verification Map

| Feature | Spec | Primary Proof Command |
|---|---|---|
| Capture & Recording Lifecycle | [capture.md](./capture.md) | `cargo test -p reaper-core capture::` + `bin/reaper status --json` |
| Export Parity & Audio DSP | [export-parity.md](./export-parity.md) | `cargo test -p reaper-render -p reaper-audio` + `bun test tests/scene-golden.test.ts` |
| Studio UI, Design System & Lint | [studio-ui.md](./studio-ui.md) | `bun run tokens:check && bun run lint && bunx react-doctor . --no-dead-code` |
| Overlay, Quick-Annotate & Proofs | [overlay-annotate.md](./overlay-annotate.md) | `cargo test -p reaper-overlay` |
| Bridge API, Adapters & Packaging | [adapters-packaging.md](./adapters-packaging.md) | `bun run scripts/verify-bridge-contract.ts && shellcheck -x bin/reaper` |
