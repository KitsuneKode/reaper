# Reaper: design craft

Applies to the Studio (`src/`), the site (`site/`), and the overlay (Cairo/GTK, which consumes the same tokens). Full rationale and measured values: `docs/DESIGN-BRIEF.md`. Brand: `brand/BRAND.md`. Tokens: `tokens/design-tokens.json` (edit, then `bun run tokens:gen`).

## The seven rules

1. **One surface per region.** Separate areas with space and a change of fill, never a border inside a border. A row of controls is one filled row, not boxed fields. Use inset panels instead of dividers.
2. **Show it when it is needed.** Idle pill: record button and grip. The inspector lists what the selection can change. Nothing appears twice.
3. **One accent, for state only:** recording, playhead, selection, the primary action. Everything else is a grey from the one ramp. Indigo is the accent; Record Red is only the record dot and active capture.
4. **Three type sizes in the app (11, 13, 15 px).** Tokens also define 12 and 20; use them only where the existing screen already does. Geist for words, Geist Mono with `tabular-nums` for every time, size and count. Weights 400 and 500 only.
5. **Gradients belong to brand surfaces and backdrops**: export backdrop presets, empty-state plates, site hero, brand plates. Never on controls or panels.
6. **Motion is short and quiet** (see Motion).
7. **Every state is designed:** empty (one sentence, one action, a gradient plate), loading (skeleton the exact shape of the content, no shimmer sweep, fade real content in over about 150 ms), error, long names, zero items, 10,000 items.

## Concentric geometry

Nested rounded shapes share a centre, so inner radius = outer radius − the gap between them. Corners that are not concentric look wrong at once.

- Radius scale (tokens): `sm` 6 (chip), `md` 8 (control), `lg` 10 (well), `xl` 14 (card). Spacing around nested content: `p-ctrl` 2, `p-well` 4, `p-card` 10, `p-shell` 10. Control heights 30 and 26 (small).
- Compute the child radius, do not pick it by eye. Example: a card at 14 with 4 px padding holds a well at 10; a well at 10 with 2 px padding holds a control at 8.
- The pill is the reference: grip ear `r = 13`, main capsule left corners 15 (source square 10 + 5 inset), right end a full semicircle of 22 around the Record capsule (22 − `CAPSULE_INSET` 5 = 17, drawn concentric). Tests in `glass.rs` assert this; keep them passing when touching the pill.
- Full pill ends use a semicircle with radius = half the height, and the inner element's radius is that minus the inset.
- Product frames in exports (backdrop → frame → screen content) follow the same rule: outer radius = inner radius + frame padding. Preview, GPU and fallback must agree (`format.rs`, `render_plan.rs`).
- Optical alignment beats mathematical alignment for icons next to text; fix by offset, not by a wrapper.

## Studio modes: dark and light

- Two complete themes from the same tokens, `.dark` class on the root (`useAppearance.ts`). Preference is `auto | dark | light`; `auto` follows the desktop's appearance via the bridge (`reaper/appearance.json`, or kuwai's), then `prefers-color-scheme`.
- Dark is the default identity ("Darkroom"): OKLCH greys tinted to hue 265, e.g. canvas `oklch(0.150 0.005 265)`, card 0.176, elevated/well 0.206, raised 0.290, stage 0.138 (the video stage is darker than the shell so the footage reads as the subject). Light canvas is Paper `oklch(0.982 0.002 265)`.
- Use semantic tokens only: `canvas`, `shell`, `card`, `elevated`, `well`, `well-hover`, `raised`, `stage`, `line`, `line-strong`, `ink-1..4`, `primary`. Never `bg-black`, `text-white`, hex or raw OKLCH in components.
- Every component is checked in both modes. Shadows differ per mode (see keys); a design that only works in dark is unfinished.
- The overlay mirrors both modes through `GlassTheme` (`glass.rs`) and `tokens_gen.rs` `DARK` / `LIGHT`.

## Surfaces and depth

- Depth comes from fill steps (canvas → card → elevated/well → raised), not from borders. Hairlines (`line`, `frame-line`) are 7 to 12 percent white (dark) and only at the outermost edge of a region.
- Elevation tokens: `shadow-raised`, `shadow-pop` (`elev-raised`, `elev-pop`). Use a token; do not write a one-off box-shadow.
- Studio layout: library is cards on one fill, no borders, poster frame, title, mono duration, actions on hover; Recordings and Screenshots are two tabs over one grid. Editor: stage centred, one inspector on the right (filled rows, label left, value + chevron right, 11 px caps section labels), timeline below with ruler and accent playhead; zoom blocks, speed ramps, captions and camera keyframes are draggable pills with magnetic snapping.

## Keys (buttons)

Use the raised key utilities, not hand-rolled buttons: `key key-solid | key-soft | key-line | key-accent | key-danger` (`tokens/key-utilities.css`, built from `--key-fill`, `--key-shadow`, `--key-lit`). The shape: transparent element, `::before` layer carrying fill and a stack of inset shadows (bright lip on top, weight at the bottom) plus six soft drop-shadow steps.

- Height 30 (26 small), radius from the scale (control = 8). Weight 500.
- Hover only on `(hover: hover) and (pointer: fine)`: brightness filter on `::before`. Press: `::before` scales to `--scale-press` (0.985) in 75 ms; menu triggers (`aria-haspopup`) do not press; `aria-expanded` holds the lit state.
- Easing for keys is `--ease-key` (`cubic-bezier(0.6, 0.6, 0, 1)`).
- Reduced motion removes the transition and the scale.
- Status tints (info, warning, success, danger) are fills with a light lip, not outlines.

## Typography details

- Geist Variable for UI, Geist Mono Variable for numbers, with `Geist Fallback` metric-matched. Brand display only (logo lockups, site hero): Mona Sans or Host Grotesk; never Instrument Serif (the `@fontsource/instrument-serif` dependency should go). The export watermark lockup uses Knewave.
- Numbers must not change width while they tick: mono + `tabular-nums` for timecodes, sizes, counts, percentages.
- Copy: sentence case, plain verbs, one sentence per empty state. No exclamation marks, no emoji in UI, no filler like "Oops".

## Motion rules

Tokens: durations `fast` 120, `base` 180, `slow` 280, `press` 75 ms; exits `exit-fast` 90, `exit-base` 120, `exit-slow` 180 ms. Springs: `snappy` (520/40/0.8), `smooth` (380/38/1), `gentle` (220/30/1). Eases: `out` `(0.23, 1, 0.32, 1)`, `in-out` `(0.77, 0, 0.175, 1)`, `key` `(0.6, 0.6, 0, 1)`. In TS import from `src/lib/motionTokens.ts`; in CSS use `--dur-*`, `--ease-*`; in Rust use `tokens_gen.rs`. Do not invent timings.

- **Exits are faster than entrances.** Pair `base`/`slow` in with `exit-base`/`exit-fast` out.
- **Animate `transform` and `opacity` only** (plus `filter` on key `::before`). Do not animate width, height, top/left or layout properties on hot paths; the one existing exception is the sidebar utility (`transition-sidebar`).
- **Nothing on keyboard actions.** Shuttle, trim, cut, jump-to-marker, command-palette commands and shortcuts apply instantly. Do not animate high-frequency surfaces (scrubbing, timeline drag, playhead, live meters).
- **Origin-aware.** Popovers and menus scale from their trigger, starting around 0.96 to 0.98, never from 0.
- **Interruptible.** Prefer springs or CSS transitions over keyframes for anything the user can reverse mid-flight; gestures track the pointer 1:1.
- **Reduced motion is honoured everywhere:** `prefers-reduced-motion: reduce` removes scale and translation, keeps at most an opacity change. New CSS includes the media query; new Motion code uses `useReducedMotion` or the project helper in `motionFeatures.ts`.
- **Stagger** at most 30 to 50 ms per item, capped to a handful; lists past that animate as one block.
- Recording state may use a quiet accent border-trail on the pill; no looping decorative animation anywhere else.
- Animate UI provides motion on primitives; do not stack a second animation on the same element.

## Site (`site/`)

- Same tokens and key utilities (`site/app/tokens.css` is generated). Geist body; display lockups in Mona Sans or Host Grotesk.
- Real product UI beats illustration: use real screenshots from `docs/screenshots` or faux UI built to the Studio's own tokens, never a different visual language.
- Hero and brand plates may use the Japanese-named gradients (Akane, Seiji, Kohaku, Fuji, Koke, Benibana, Ruri, Hinoki, Shiso, Sumi) or soft blurred meshes with fine grain. Controls stay flat-keyed.
- One section per screen, plain copy, no AI tells (no eyebrows with numbering, no "not X, it's Y" lines, no em-dash chains).

## Check loop before a UI change lands

1. `bin/reaper-gate` (includes token ratchet and React Doctor 100/100).
2. Open the surface headlessly in dark and light, at desktop and narrow widths, with `?data=worst`, `?data=empty`, `?data=one`, `?data=huge`.
3. Open every new menu, dialog and popover; Base UI structure errors only show at runtime.
4. Check layout shift on a slow network with cache off; reserve space for images, fonts and numbers.
5. Review motion against the rules above: purpose, token, exit speed, reduced motion, keyboard path.
6. Capture screenshots of each state with `bin/reaper-rehearse`.
