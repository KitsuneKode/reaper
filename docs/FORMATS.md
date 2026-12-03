# Formats, reframing and the "Shot on REAPER" mark

Pick a format in **Inspector → Canvas → Format**. A format sets the canvas, frame rate,
bitrate target and webcam position. It also sets how a 16:9 recording fits a vertical or
portrait canvas. The preview, the GPU exporter (`reaper-render`) and the ffmpeg fallback
(`reaper-core::export`) all use one layout: `crates/reaper-core/src/format.rs`, ported to
`src/lib/format.ts`. `tests/fixtures/format-golden.json` pins that layout for both.

## Presets

| Group      | Format            | Canvas    | fps | Bitrate target | Length guidance                           |
| ---------- | ----------------- | --------- | --- | -------------- | ----------------------------------------- |
| Short-form | Reels             | 1080×1920 | 30  | 10 Mbps        | 3 min (longer isn't recommended)          |
| Short-form | TikTok            | 1080×1920 | 30  | 10 Mbps        | 60 min upload limit                       |
| Short-form | Shorts            | 1080×1920 | 60  | 12 Mbps        | 3 min                                     |
| Long-form  | YouTube 1080p     | 1920×1080 | 60  | 12 Mbps        | over 15 min needs a verified account      |
| Long-form  | YouTube 1440p     | 2560×1440 | 60  | 24 Mbps        | same                                      |
| Long-form  | YouTube 4K        | 3840×2160 | 60  | 53 Mbps        | same                                      |
| Long-form  | X                 | 1920×1080 | 60  | 10 Mbps        | 2 min 20 s without Premium                |
| Feed       | LinkedIn 1:1      | 1080×1080 | 30  | 8 Mbps         | 15 min                                    |
| Feed       | LinkedIn 4:5      | 1080×1350 | 30  | 8 Mbps         | 15 min                                    |
| Feed       | Square            | 1080×1080 | 30  | 8 Mbps         | none                                      |
| Feed       | GitHub            | 720p      | 30  | sized to 10 MB | none                                      |

The frame rate is capped at the project's own rate. The Share (H.264), Master (HEVC) and
Showcase (AV1) encodes all aim at the bitrate target. A size limit (GitHub) sets the bitrate
instead, and GIF ignores it. When the cut runs longer than the guidance, the Canvas tab and the export menu
show a quiet note. Nothing is blocked.

### Where the limits come from (checked December 2026)

- YouTube Shorts are up to 3 minutes, and uploads over 15 minutes need a verified account
  (YouTube Help, "Upload videos longer than 15 minutes" and "Shorts").
- X takes 2 minutes 20 seconds on free accounts (X Help Center, "How to post a video").
- LinkedIn takes videos up to 15 minutes from the desktop (LinkedIn Help, "Video
  specifications").
- Reels: Instagram uploads go to 20 minutes, but only Reels of 3 minutes or less are
  recommended to non-followers. This comes from secondary sources; Meta's help pages are vague.
- TikTok: 60-minute uploads and 10 minutes in-app. Also from secondary sources.

Platforms change these often. Each limit and its sentence live on one preset in
`src/editor/video/constants.ts` (`maxDurationMs`, `durationNote`), and
`PLATFORM_LIMITS_CHECKED` records the date they were checked.

## Vertical from a 16:9 recording

**Framing** in the Canvas tab picks one of two modes:

- **Follow** (the default for Reels, TikTok and Shorts) crops a canvas-shaped slice of the
  recording and moves it with the cursor. A dead zone (18 % of the slice, closing as a zoom
  engages) stops it from chasing small moves. A zoom pulls the slice to the zoom target.
  The slice moves on the screen-zoom spring, integrated at a fixed 20 ms step from the trim
  start, so the preview, the GPU export and the fallback land on the same rectangle
  (`ReframeTrack` in `reaper-scene`, `src/lib/reframe.ts`).
- **Fit** shows the whole recording, letterboxed over the backdrop.

## One render plan

Both exporters read one `RenderPlan` (`crates/reaper-core/src/render_plan.rs`): for every
output frame, the source moment, the reframe slice, the zoom inside it, the cursor and the
camera's read. The GPU export samples the recording with it; the ffmpeg fallback turns it
into one `crop@view` command per output frame whose view changes (via `sendcmd`), scaled to
the frame, so Follow tracking and zooms land on the same rectangle. The fallback draws the
browser bar from the compositor's recipe as a still, and the cursor (shape, size, click,
idle fade, ripple, motion blur) as a gray + alpha layer streamed to ffmpeg, painted on the
CPU from the compositor's shapes (`cursor_paint.rs`). In the parity test the two land within
4/255 on geometry and 0.11 px on the cursor.

The fallback still leaves out 3D tilt, the halftone backdrop, the keystroke overlay,
switching between monitors, and the camera's motion, border, crop zoom and background blur
(`fallback_gaps`). When an export would run on the fallback (no GPU worker, or the worker
exits with status 3 because it found no usable GPU) and the project uses any of them, the
bridge answers 409 with the list and renders nothing; the studio asks, and exports again
with `accept_fallback_gaps` once the person agrees.

## Safe areas

On Reels, TikTok and Shorts the canvas keeps clear of the platform's chrome: the top bar, the
caption and buttons along the bottom, and the action rail on the right. **Show safe area**
draws these zones over the preview. They never appear in an export. Captions, the keystroke
HUD and the webcam bubble stay inside the safe rectangle, and the mark sits in its
bottom-right corner. Top captions are pushed below the top bar, bottom ones above the bottom
inset. The ffmpeg fallback burns captions with libass using the bundled Geist and the same
placement rules (`subtitle_force_style`), so they land within a few pixels of the GPU export;
its box has square corners. Cut transitions (fade dips to black, dissolve shows the backdrop)
run in all three renderers and in every format; the fallback ramps them linearly where the
others ease them. The insets (`safe_insets` / `safeInsets`) approximate each app's current
layout. They are not published numbers.

## Webcam layouts

Each format brings a webcam default: a small bubble near the top right on verticals, a
corner bubble on 16:9 and a feed-sized bubble on 1:1 and 4:5. On fixed canvases, **Camera →
Placement → On top** stacks the camera above the recording. The camera takes the top 38 % of
the padded area.

## "Shot on REAPER"

Exports carry a small "Shot on REAPER" mark in the bottom-right of the safe area. Its height
is 6 % of the shorter side, so it scales with the output. Captions that would cover it lift
above it. Every video and GIF export can carry it. Screenshots, project thumbnails and
timeline frames never do.

- The mark is on by default. In the export menu, clicking the **Shot on REAPER** row turns it
  on. Turning it off takes a 0.7 s press-and-hold, with a ring that fills while you hold.
  Space or Enter work the same way from the keyboard.
- Turning it off is remembered as your preference
  (`localStorage["reaper:export:watermark"]`). Each project also records the choice it was
  exported with (`VideoProject.watermark`), so re-exporting an old project keeps its look.
- The mark is a pre-rendered PNG (`assets/watermark/shot-on-reaper.png`). All three
  renderers scale it with the same Lanczos filter to the same rectangle. To rebuild it, run
  `python3 scripts/gen-watermark.py`, which needs Pillow.

## Font credit

"REAPER" in the mark is set in **Knewave** by Tyler Finck (2012), licensed under the SIL Open
Font License 1.1 (`assets/fonts/OFL-Knewave.txt`). "Shot on" is set in Geist.
