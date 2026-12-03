# Reaper brand

Reaper is a screen recorder, screenshot tool and launch-video studio for Linux and Hyprland.

## The mark

**Sweep** is a single crescent cut on a diagonal around a detached record dot. The cut gives the crescent the motion of a scythe and opens the counter so the dot has room to read. At 16 px the crescent stays continuous and the dot still reads as a distinct signal. The same path holds up at 512 px. The hand-drawn uppercase wordmark carries the diagonal into the legs of its two Rs.

Five original directions are in [`explorations/`](explorations/). Blade has the clearest scythe silhouette but loses the recording cue. Frame reads as a crop control. Shutter's central diamond fades at 16 px. Splice reads as an R, but its red inset closes up at favicon size. Sweep keeps a distinct silhouette and a recording cue in both color and monochrome.

### Clear space and minimum size

Use **H** for the visible height of the crescent. Leave at least **⅓ H** of open space around the visible artwork. When pairing mark and wordmark, align their centers vertically, set the wordmark caps to **⅔ H**, and leave at least **⅓ H** between the visible shapes. Apply the same clearance around the combined signature.

| Artwork | Minimum screen size |
| --- | --- |
| Standalone mark | 16 × 16 px canvas |
| Wordmark | 96 px wide |
| Paired signature | 40 px mark canvas and approximately 129 px wordmark width |
| App icon | 16 × 16 px canvas |

Use full color on Paper, Ink mono on light artwork, and Paper reversed on dark artwork. Use the app icon when a background can change unexpectedly. Keep the SVG proportions and the opening around the dot intact. Reserve the red dot in the interface for an active recording. Use neutral marks beside live capture controls.

## Palette

The palette names existing studio tokens. The hex column gives their 8-bit sRGB equivalents for SVG and raster exports.

| Name | Role | OKLCH | Hex | Existing token |
| --- | --- | --- | --- | --- |
| Ink | Dark ground and light-ground mono artwork | `oklch(0.150 0.005 265)` | `#0a0b0d` | Dark `canvas` |
| Paper | Light ground and reversed artwork | `oklch(0.982 0.002 265)` | `#f8f9fa` | Light `canvas` |
| Signal Indigo | Color artwork and selection on light | `oklch(0.520 0.200 272)` | `#4556d9` | Light `primary` |
| Signal Indigo, dark | Focus and selection on dark | `oklch(0.640 0.180 272)` | `#6880f8` | Dark `primary` |
| Record Red | Record dot and active capture signal | `oklch(0.654 0.232 28.7)` | `#ff3b30` | `mark-focal` |
| Graphite | Recessed dark surface | `oklch(0.206 0.007 265)` | `#16171b` | Dark `elevated` |
| Slate | Raised dark surface | `oklch(0.290 0.009 265)` | `#292b30` | Dark `raised` |
| Smoke | Muted detail on light | `oklch(0.460 0.012 265)` | `#55585f` | Dark `ink-4` |
| Ash | Secondary detail on dark | `oklch(0.645 0.012 265)` | `#8a8e95` | Dark `ink-3` |
| Frost | Secondary type on dark | `oklch(0.735 0.010 265)` | `#a6a9b0` | Dark `ink-2` |
| Mist | Light tonal ground | `oklch(0.930 0.004 265)` | `#e6e8eb` | Light `well-hover` |

Geist carries interface text at 11, 13 and 15 px in weights 400 and 500. Geist Mono uses tabular figures for timecodes, counts and sizes. The logo lettering is outlined. The export watermark uses the shipped Geist and Knewave **Shot on REAPER** lockup. Its original [PNG](../assets/watermark/shot-on-reaper.png) is 502 × 148, with a built-in shadow for use over footage.

## Files

| File | Use |
| --- | --- |
| [`logo-mark.svg`](logo-mark.svg) · [`logo-mark-mono.svg`](logo-mark-mono.svg) · [`logo-mark-reversed.svg`](logo-mark-reversed.svg) | Standalone color, Ink and Paper marks |
| [`logo-wordmark.svg`](logo-wordmark.svg) · [`logo-wordmark-mono.svg`](logo-wordmark-mono.svg) · [`logo-wordmark-reversed.svg`](logo-wordmark-reversed.svg) | Outlined wordmark in Indigo, Ink and Paper |
| [`icon/reaper.svg`](icon/reaper.svg) | App icon master |
| [`icon/reaper-16.png`](icon/reaper-16.png) · [`32`](icon/reaper-32.png) · [`48`](icon/reaper-48.png) · [`64`](icon/reaper-64.png) · [`128`](icon/reaper-128.png) · [`256`](icon/reaper-256.png) · [`512`](icon/reaper-512.png) · [`1024`](icon/reaper-1024.png) | App icon PNGs at native size |
| [`social-card.svg`](social-card.svg) · [`social-card.png`](social-card.png) | 1200 × 630 landing-page link preview. Use the PNG in social metadata. |
| [`index.html`](index.html) | Offline brand book with embedded artwork and type specimens |
| [`../public/favicon.svg`](../public/favicon.svg) · [`../public/favicon.ico`](../public/favicon.ico) | Studio favicons. Linux desktop packaging installs the SVG under the existing desktop ID. |
| [`../electron/icon.png`](../electron/icon.png) | 256 px BrowserWindow icon shipped beside the Electron entry point |

The Linux packages already install `public/favicon.svg` as the scalable hicolor icon. Electron loads its packaged PNG from beside `main.mjs`. Rebuild the icon PNGs from `icon/reaper.svg` at their named sizes with `rsvg-convert -w SIZE -h SIZE`. Use the 16, 32 and 48 px PNGs for the ICO and the 256 px PNG for Electron. Keep the favicon SVG in sync with the icon master. The pill's pins-tray button uses the existing theme-colored glyph.
