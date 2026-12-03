# Reaper design brief

What Reaper's studio, pill and brand should look and feel like, with exact
values. Gathered 2026-12-02 from the sources at the end. Values marked
*measured* were read from the live page or sampled from the image; nothing here
is guessed unless it says so.

## 1. The rules (read these first)

1. **One surface per region.** Separate areas with space and a change of fill,
   never a border inside a border. A row of controls is a filled row, not a
   boxed field.
2. **Show it when it's needed.** The pill shows the main action and nothing
   else until hovered or summoned. The inspector shows what the selection can
   change. Nothing appears twice.
3. **One accent, for state only:** recording, playhead, selection, the primary
   action. Everything else is a grey from one ramp.
4. **Three type sizes in the app** (11, 13, 15 px), Geist for words, Geist Mono
   with tabular figures for every time, size and count.
5. **Gradients live on brand surfaces and backdrops, never on controls.**
6. **Motion is short and quiet:** springs or a strong ease-out, exits faster
   than entrances, transform and opacity only, nothing on keyboard actions,
   reduced motion respected everywhere.
7. **Every state is designed:** empty, loading (skeleton the exact shape of the
   content), error, long names, 0 and 10,000 items.

## 2. Type

| Use | Face | Notes |
|---|---|---|
| Interface | **Geist** (already installed) | 11 / 13 / 15 px; weights 400 and 500 only in the app |
| Numbers, timecodes, sizes | **Geist Mono**, `font-variant-numeric: tabular-nums` | numbers never change width while they tick |
| Brand display (logo lockups, landing hero) | **Mona Sans** or **Host Grotesk** (both free, Google Fonts) | wide, confident, not overused |
| Avoid | **Instrument Serif** | it is the most overused "AI" serif right now; `@fontsource/instrument-serif` is still in `package.json` and should go |

Shortlists seen in the sources: Athrix's six (Instrument Serif, General Sans,
Geist, Satoshi, Cal Sans, Inter); Volkan's ten (Geist, Inter, Manrope, Space
Grotesk, Instrument Serif, Fraunces, Bricolage Grotesque, Newsreader, JetBrains
Mono, IBM Plex Mono); Damir's twenty display faces (Bricolage Grotesque, Bagel
Fat One, Kalnia, Silkscreen, Syne, Danfo, Gabarito, Big Shoulders, Unbounded,
Mona Sans, Ojuju, Archivo, Young Serif, Gloock, Host Grotesk, Zilla Slab,
Funnel Display, Schibsted Grotesk, Besley, Epilogue). All are free.

## 3. Colour

### Greys (Oliur's ramps, *measured*)

Pick **one** ramp for the whole app. Recommended: **Tinted** (a cool, slightly
blue grey that reads premium on dark glass) or **Zinc** (neutral).

| Step | Gray | Zinc | Slate | Stone | Tinted |
|---|---|---|---|---|---|
| 0 | #ffffff | #ffffff | #ffffff | #ffffff | #ffffff |
| 50 | #fafafa | #fafafa | #f9fafc | #fafaf8 | #f8f9fd |
| 100 | #f5f5f5 | #f4f4f4 | #f0f4f8 | #f5f5f3 | #f4f5f9 |
| 200 | #e5e5e5 | #e4e3e7 | #e1e8ef | #e7e4e3 | #e5eaef |
| 300 | #d4d4d4 | #d4d3d9 | #cbd5e0 | #d7d3cf | #cdd5df |
| 400 | #a1a1a1 | #9f9fa9 | #92a0b9 | #a5a099 | #9da5b0 |
| 500 | #737373 | #71717b | #63748e | #79726c | #737b88 |
| 600 | #525252 | #52525c | #45556c | #57544d | #535b68 |
| 700 | #404040 | #3f4044 | #314158 | #44413c | #2f363f |
| 800 | #262626 | #272729 | #1d2a3d | #292524 | #20272f |
| 900 | #171717 | #18181a | #0f172a | #1d1916 | #14191f |
| 950 | #0a0a0a | #09090b | #030619 | #0b0a08 | #0c0f16 |

### Accent ramps (Volkan's palettes, *measured*, 50 → 950)

Choose one accent. **Indigo** or **Sky** suit a recording tool (cool, calm,
reads as "live" without alarm); keep **Crimson** for the record dot only.

| Name | Base | Ramp |
|---|---|---|
| Indigo | #3b4fd2 | #f3f6fd #e4eafc #c8d6fb #a5bbfd #7f99fb #5d78f5 #3c4fd2 #3245ab #222e80 #10175e |
| Sky | #4b93c9 | #eff6fb #daedfb #b4dbfb #90c4f0 #6ca6d7 #4b93c9 #32709f #1e577e #0c3d5d #02253d |
| Coral | #e2664c | #fdf3f1 #fde4de #fac8bd #fca38c #e77d65 #ad442e #8c2e1a #681b0c #440a02 |
| Amber | #dfa339 | #fdf4e8 #fee7ca #f9cf92 #e3b36e #af7904 #8e6205 #6d4a02 #4c3401 #312001 |
| Sage | #6f8a6b | #ebfae8 #ddf0db #caddc6 #aec3ab #8fa88c #6f8a6b #5c7257 #435942 #2f3f2c #1a2717 |
| Crimson | #c13b3a | #fcf3f2 #fde4e1 #fdc8c3 #fda199 #ef7871 #d85351 #c13b3a #912627 #6a1419 #490108 |
| Paper (neutral) | #f2f1ec | #f2f1ec #ebeae6 #d8d7d2 #bebdb9 #a09f9b #868581 #6d6c67 #53524e #3b3a36 #24231f |
| Graphite (neutral) | #1f1e1c | #f7f6f2 #ebeae6 #d8d7d3 #bebdbb #a09f9d #868581 #6d6c68 #535250 #3b3a38 #1e1d1b |

### Gradients (Ruben Hume's ten Japanese gradients, *sampled* top → bottom)

For the export backdrop presets, the library's empty state, the landing hero
and brand plates. Never on buttons or panels.

| Name | Stops |
|---|---|
| Akane (madder red) | #ddcfcf → #e9a5a6 → #f25767 → #723750 → #31233d → #1e1b30 |
| Seiji (celadon) | #27544d → #3d7165 → #598f7f → #81ae99 → #a7c9b1 → #c6d8c0 |
| Kohaku (amber) | #d8af7e → #f0c479 → #e3ae66 → #c47d3b → #aa6b38 → #774a33 |
| Fuji (wisteria) | #5d5378 → #7b7098 → #978db2 → #b1a6c4 → #c9bdd3 → #dbcbd6 |
| Koke (moss) | #cad29f → #b2bc7d → #96a466 → #7a8b57 → #5f7149 → #45573f |
| Benibana (safflower) | #742f42 → #a13a4f → #c7515d → #e37b72 → #ec9a85 → #efb399 |
| Ruri (lapis) | #1f294a → #2e417c → #3f5fb5 → #577dc6 → #88adda → #bbcce0 |
| Hinoki (cypress) | #e5d8b8 → #dbc59e → #c9ad86 → #b29170 → #9b795e → #80644f |
| Shiso (perilla) | #d7c0ca → #c79cb0 → #af7d98 → #97607f → #7d4a6b → #5f3a5b |
| Sumi (ink) | #313536 → #42474a → #545c5e → #7a8080 → #9ea4a0 → #c1c2bc |

Damir's font cards show the other premium treatment: a soft, heavily blurred
mesh of two or three of these hues with fine grain on top. Use it for brand
plates and the landing hero only.

## 4. The button (Kobra's "raise", *measured* from kobra.systems)

The feel you asked for (lighter on top, heavier at the bottom) is a stack of
inset shadows on a `::before` layer behind the label, plus a six-step soft drop
shadow. The element itself stays transparent so focus rings and text stay crisp.

Structure:
- Button: `position: relative; isolation: isolate; background: transparent;`
  height 36 px (32 px small), radius 10 px (pill = full), 14 px, weight 500.
- `::before`: `position: absolute; inset: 0; z-index: -1; border-radius: inherit;`
  `background: var(--raise-fill); box-shadow: var(--raise-shadow);`
  `transition: scale 200ms, filter 200ms, box-shadow 200ms` on
  `cubic-bezier(0.6, 0.6, 0, 1)`.
- Hover (pointer devices only): `filter: brightness(1.06–1.25)` on `::before`.
- Press: `::before` scales to **0.985** (0.997 × 0.985 for full-width buttons),
  75 ms in; nothing scales under reduced motion; menus (`aria-haspopup`) don't press.

Dark primary (white button on dark UI) shadow, top to bottom:

```css
--raise-shadow:
  inset 0 1px 0 #fffffff2,            /* bright top lip */
  inset 0 1px 2px -0.5px #fffc,
  inset 0 12px 16px -10px #ffffffb3,  /* light falling from the top */
  inset 0 -12px 16px -10px #0000003d, /* weight at the bottom */
  inset 0 -1px 2px -1px #00000024,
  0 0 0 1px #0006,                    /* edge */
  0 .5px .5px #00000029, 0 2px 2px -1px #0000001f, 0 3px 3px -1.5px #0000001a,
  0 5px 5px -2.5px #00000014, 0 8px 8px -3px #0000000f, 0 12px 12px -6px #0000000d;
```

Dark secondary: fill `var(--secondary)`, lip `inset 0 1px 0 #ffffff1f`, soft
inner light `inset 0 8px 24px -4px #ffffff0f`, edge `0 0 0 1px #00000059`, the
same six drop steps; hover `brightness(1.2)`.

Dark outline: fill = background mixed with 4 % white, `inset 0 0 0 1px #ffffff1a`
as the edge, the same drop steps; hover `brightness(1.3)`.

Light theme (*measured*):

```css
/* primary (dark button on light UI), hover brightness(1.25) */
--raise-shadow: inset 0 1px 0 #ffffff24, inset 0 1px 2px -.5px #ffffff1f,
  inset 0 8px 24px -4px #ffffff1a, inset 0 -4px 12px -4px #ffffff0f,
  0 0 0 1px color-mix(in oklch, var(--primary), black 40%),
  0 .5px .5px #00000014, 0 2px 2px -1px #00000014, 0 3px 3px -1.5px #00000014,
  0 5px 5px -2.5px #00000012, 0 8px 8px -3px #0000000f, 0 12px 12px -6px #0000000d;
/* secondary */
--raise-shadow: inset 0 1px 0 #ffffffe6, inset 0 1px 2px -.5px #ffffffb3,
  inset 0 -6px 12px -6px #0000000a, inset 0 -1px 0 #0000000d, 0 0 0 1px #0000000f,
  0 .5px .5px #0000000a, 0 2px 2px -1px #00000008, 0 3px 3px -1.5px #00000006,
  0 5px 5px -2.5px #00000005, 0 8px 8px -3px #00000004, 0 12px 12px -6px #00000003;
/* outline */
--raise-shadow: inset 0 -1px 0 #0000000d, inset 0 -6px 12px -6px #00000009,
  0 0 0 1px #00000012, 0 .5px .5px #0000000d, 0 2px 2px -1px #00000009,
  0 3px 3px -1.5px #00000008, 0 5px 5px -2.5px #00000006, 0 8px 8px -3px #00000004,
  0 12px 12px -6px #00000003;
/* destructive: fill #c11d22 light / #c8161b dark, edge oklch(36.5% .197 26.4) */
```

Status tints (light / dark fill): info #e8f1fe / #1c2842, warning #fef3dc /
#332712, success #e7f4ea / #13301c, danger #feebe9 / #3e1e1c; lip #ffffffb3
light / #ffffff14 dark.

**Push** (a 3-D key): `box-shadow: 0 var(--push-lift) 0 0 var(--push-face),
0 7px 8px -6px var(--push-cast)` with `--push-face: color-mix(in oklch,
var(--border), black 6%)`, `--push-cast: #00000014`, a sheen
`inset 0 1px 0 0 #ffffff29` on `::before`. Hover lifts by `--push-hover`
(shadow grows to `0 9px 11px -7px`), press travels down `--push-travel`
(shadow shrinks to `0 2px 3px -2px`).

Token names to reuse: `--raise-fill`, `--raise-shadow`, `--raise-lit`,
`--raise-lip`, `--raise-shade`, `--raise-edge`, `--raise-contact`.

Kobra's own source is $19 per component. Build ours from these tokens in
`src/components/ui/button.tsx` rather than copying theirs.

## 5. The kit (how the layers stack)

| Layer | Library | State in Reaper |
|---|---|---|
| Primitives | **Base UI** via shadcn `base-nova` | done |
| Motion on every primitive | **Animate UI** (`npx @animate-ui/cli@latest animate all` swaps every Base UI import for an animated one with the same API) | to do |
| Special pieces | **motion-primitives** (`npx motion-primitives@latest add <name>`): Toolbar Expandable / Toolbar Dynamic (pill), Morphing Dialog (library card → editor), Transition Panel (inspector tabs), Animated Background (segmented highlight), Sliding Number (timecode), Border Trail (recording), Image Comparison (before / after) | to do |
| Toasts, ⌘K | **Sonner**, **cmdk** | done |
| Editor state, dragging, counters | **zustand**, **dnd kit**, **NumberFlow** | to do |
| Live mic level (voice-over) | **Liveline** | to do |
| Charts (export stats, storage) | **recharts** via **evilcharts** (`npx shadcn@latest add @evilcharts/recharts-<chart>`) | later |
| Long library | **Virtuoso** | when > 200 items |
| Icons | **Kubai Icons** (MIT, 5,345 icons that animate on hover, `npm i kubai-icons-react`, two-tone from one accent, reduced motion respected) or stay on Lucide | decide once |
| Animated text | **torph** (text that morphs between states, e.g. "Recording" → "Saved") | optional |

Paid, only if a specific piece is worth it: Bencho Pro (time scrubber, voice
note, 180 UI sounds; €79/yr or €129 once), Skiper ($129), Motion+ (Curtains,
AnimateNumber), Aceternity all-access, BoardUI Pro (React Aria, not Base UI:
use for layout ideas only), Kobra Pro.

## 6. Surfaces

- **Pill:** Toolbar Expandable. Idle = one record button and a grip. Hover or
  Super+Shift+K = source, mic, camera. Recording = timer (Sliding Number), pause,
  stop, and a Border Trail in the accent. Never in the recorded frame.
- **Library:** cards on one fill, no borders, poster frame, title, duration in
  mono. Hover reveals actions. Click morphs the card into the editor.
  Recordings and Screenshots are two tabs over one grid, with folders as
  filters, not two apps.
- **Editor:** stage centred; one inspector on the right in Bencho's style
  (filled rows, label left, value + chevron right, section labels in 11 px
  caps); the timeline below with a ruler + red playhead (Bencho's time
  scrubber is the model), clips with handles, zooms as draggable pills.
- **Voice-over:** a mic button on the timeline. Hold to record from the
  playhead, slide left to cancel (Bencho's voice note), live level bars, a 3-2-1
  count-in, lands as its own track, cleaned by reaper-audio (RNNoise, −16 LUFS).
- **Empty states:** one sentence, one action, a gradient plate behind.
- **Skeletons:** exact shape of the content (poster, two text lines), no
  shimmer sweep; fade the real content in over 150 ms.

## 7. Brand

Model the brand book on Kargul's Covalent guidelines: Foundation (marks,
construction, clear space, minimum sizes), Colour palette with named colours,
Typography, Tone of voice, Graphic language, Applications, Exports (PNG, SVG,
"Copy for Figma", PDF). Covalent's specifics worth copying: the mark is built
from one idea (nine ellipses in an orbit), construction is given in units of
the symbol height H (clear space 0.5H, signature 6.06H wide), colours have
names (Vacuum Black, Isotope Grey, Valence Orange #FF7A1A, Bond Green #01DE7F)
and are specified in Display-P3.

For Reaper: the mark should come from what it does (a frame being captured, a
shutter, a playhead). Generate 6–8 directions with an image model (Codex /
Gemini through Antigravity), pick one, then redraw it as clean SVG by hand or
with the `ip-as-logo` skill. Name the colours.

## 8. Landing page (later)

Next.js + shadcn (Base UI) + Motion, built with `hallmark` (structure and
taste), `stageshow` (faux product UI and cursor demos of the pill and editor),
`frontend-design`, and Aceternity's product-page blocks for inspiration.
Gradient plates from §3, Mona Sans or Host Grotesk display, Geist body.
Copy with the copywriting skill, interface copy with `better-writing`.

## 9. The check loop

Run before any UI change lands:

1. `npx transitions-agent`: local, deterministic motion score 0–100 with fixes
   as diffs; gate PRs at ≥ 85.
2. `/review-animations`: approve or block.
3. `/fix-layout-shift`: slow network, cache off, mobile and desktop widths.
4. `/break-ui`: worst-case data toggle.
5. `react-doctor` and `bin/reaper-gate` (already in the repo).
6. Screenshots of every state through `bin/reaper-rehearse`.

Workflow order from aiforui.dev:
- Existing surfaces: `/remove-animations` → `/improve-animations` →
  `/find-animation-opportunities` → `/animate` → `/animation-performance`.
- New pieces (voice-over, timeline): `/prototype` → `/animate` → `/break-ui` →
  `/review-animations` → `/learn-taste`.

## Sources

aiforui.dev/skills and its workflows; animate-ui.com/docs; motion-primitives.com/docs;
bencho.dev (time scrubber, voice note); skiper-ui.com; kobra.systems/components/button;
transitions.dev; icons.kubai.design; boardui.com; branding.kargul.studio/covalent;
X posts by @rubenhume (gradients), @volkanakielle (fonts, palettes),
@athrix_codes (fonts), @UltraLinx (greys), @heydamir (display fonts),
@neropursue (library list); Manu Arora's channel (chapters only, the
transcript needs sign-in).
