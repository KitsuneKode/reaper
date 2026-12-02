# Studio UI, Design System & Lint

## User Behavior
Reaper Studio renders a cohesive Studio Darkroom interface with unified iOS-blue interactive accents, Geist typography, accessible Base UI `shadcn/ui` controls, `⌘K` command palette, zoomable timeline, frame stepping, and dev-only Agentation feedback toolbar.

## How to Drive
- `bun run tokens:check`
- `bunx oxfmt --check src tests && bunx oxlint --deny-warnings src tests`
- `bunx tsc --noEmit && bun test && bun run build`
- `bunx react-doctor . --no-dead-code`

## Expected Evidence
- React Doctor score **100 / 100** with 0 errors and 0 warnings.
- Zero `SF Pro` references, zero raw native `title=` attributes, zero `agentation` bytes in production `dist/`.

## Failure Signals
- Any React Doctor regression below 100/100 or Oxc/`@shadcn/lint`/token-ratchet failure.
- `agentation` leaking into production bundle `dist/`.
