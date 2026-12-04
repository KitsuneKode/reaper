# Video annotations: the plan

**Built so far** (`feat/batch3-reconcile`): phase 1 (unknown fields pass through;
`min_reader` refuses saves and exports of a newer take), phase 2 (redactions in the
preview, GPU export and fallback, with the leak, frame-edge, monitor and round-trip tests),
and placing redactions in the studio (the Marks lane, stage handles, the Canvas inspector's
"Hidden regions"). Not yet: the marks of phase 3 and phase 4. Phase 1 ships in a release
of its own before any build writes `annotations`.

This page is the contract the build follows: what a
mark on a take is, where it sits among the layers, how a redaction keeps a
secret through every renderer, and what happens at the edges. It covers what
Neon's review asked of §3 (phase 4): the schema, the z-order contract,
redaction in source space and the edge cases, worked out against the code at
`feat/studio-pass` f183954. The review's own text wasn't available to this pass.

**The owner's decision (binding).** Arrows, callouts and redactions are added
after recording, in the editor. They are project data, applied when the take is
drawn, and are never burned into the recording. Live drawing during a take is a
maybe-later and is not part of this plan.

## What there is to build on

- **Screenshot marks.** `AnnotationItem` (`crates/reaper-core/src/project.rs`)
  already describes every mark kind: `arrow`, `rect`, `ellipse`, `pen`,
  `highlight`, `spotlight`, `step`, `text`, and `blur` with
  `redact_style` = `pixelate`, `blur` or `solid`. Points are fractions of the
  picture (`rectOf` in `src/editor/annotations.ts`). Every size and colour lives
  once in `src/editor/markSpec.ts` (`MARK_SPEC`). `docs/MARKS.md` is the
  contract between the studio and Quick Annotate.
- **Three video renderers.**
  - **Preview:** Canvas 2D, `drawVideoComposite` in `src/editor/composite.ts`.
  - **GPU export:** one fragment pass, `fs_main` in
    `crates/reaper-render/src/compositor.wgsl`. Text arrives as premultiplied
    textures rasterized with `ab_glyph`, like the caption pill.
  - **ffmpeg fallback:** `crates/reaper-core/src/export.rs`. It names what it
    would leave out in `FallbackConsentDialog`, or refuses up front, as it does
    for monitor switches.
- **Timed items on the source clock.** Captions, zooms, chapters and monitor
  switches all keep source milliseconds. `EditDecisionList` maps output time to
  source time through trims, cuts and speed ramps, so an item keyed in source
  time moves with every edit for free.

## Schema

A new list on `VideoProject`, defaulting to empty:

```rust
#[serde(default)]
pub annotations: Vec<VideoAnnotation>,

pub struct VideoAnnotation {
    /// The mark itself, exactly the screenshot schema: kind, points as 0–1
    /// fractions, colour, stroke, text, step number, redact style.
    #[serde(flatten)]
    pub mark: AnnotationItem,
    /// Shown from `start_ms` to `end_ms` on the take's source clock, like captions.
    pub start_ms: u64,
    pub end_ms: u64,
    /// "screen": the points are fractions of the recorded screen and the mark
    /// moves with zoom, reframe and format. "frame": fractions of the output
    /// frame, for titles and callouts that hold still. Redactions are always "screen".
    pub anchor: String,
    /// Which monitor's picture the points belong to, on a multi-monitor take.
    /// None on a single-screen take.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub monitor: Option<String>,
}
```

- **`anchor` defaults to `"screen"`.** An arrow means "this button", so it has
  to stay on the button when a zoom moves the picture. Under the camera
  transform only the **points** move: stroke, arrowhead, text size and step
  radius stay at their on-screen size (`u = max(frame W, frame H) / 1440`, as in
  MARK_SPEC). A zoom never fattens an arrow.
- **Enter and exit** are a fade of `duration.fast` (120 ms) from
  `tokens/design-tokens.json`, measured in output time. A 2× speed ramp therefore doesn't halve the fade.
  There is no per-mark animation choice in v1.
- **The studio type** in `src/lib/types.ts` mirrors this. A test keeps it equal
  to the Rust type, as `tests/markSpec.test.ts` does for MARK_SPEC.

### Before the field ships: keep unknown fields

`VideoProject` drops fields it doesn't know when it loads, and a save then
writes the project without them. A build from before annotations would open a
project, save it, and silently remove its redactions. The next export, from any
build, would show what they hid.

So the first commit of this work adds a pass-through for unknown fields to
`VideoProject`: `#[serde(flatten)] extra: serde_json::Map<String, Value>`. It
must ship in a release before any build can write `annotations`. Builds older
than that pass-through can't be fixed. The release that adds annotations bumps a
`min_reader` number, and the studio refuses to save a project whose number is
newer than its own.

## Z-order contract

From the back to the front. Preview, GPU and fallback all keep exactly this
order. The two new layers are 3a and 3b, plus the frame marks in 6.

| # | Layer | Space | Where it is drawn today |
|---|---|---|---|
| 1 | Backdrop | output | `paintBackdrop`, `sample_backdrop` |
| 2 | Frame shadow, browser bar | output | static layer, `browser_chrome` |
| 3 | Screen picture: monitors, packed preview or video | source, under the camera transform | `drawMonitorLayers`, `sample_screen_zoomed` |
| **3a** | **Redactions** | source, applied to the picture before anything samples it | new |
| **3b** | **Screen-anchored marks** | source points, output-size strokes | new, still under the frame clip |
| 4 | Click ripple, cursor | source, under the camera transform | `drawCursor`, `draw_cursor` |
| 5 | Webcam bubble (shadow, rim, edge blur) | output | `webcamRectAt`, the camera block in `fs_main` |
| 6 | **Frame-anchored marks** | output frame | new |
| 7 | Dip to black | output | `dip_black` |
| 8 | Keystroke HUD | output, safe area | `active_keystroke` |
| 9 | Captions | output, safe area | `active_caption` |
| 10 | Watermark | output | `drawWatermark`, the mark texture |

Why the new layers sit where they do:

- **The cursor stays above screen marks.** The cursor is what the viewer
  follows. An arrow pointing at a button must not hide the pointer clicking it.
- **The webcam bubble is above screen marks but below frame marks.** The bubble
  is a person. A mark aimed at the screen shouldn't draw across a face. A frame
  mark is a deliberate overlay, so it may. The editor shows when a screen mark
  sits under the bubble, using the same rect as `webcamRectAt`.
- **Marks fade with the scene.** Both mark layers multiply by `scene_alpha` and
  sit below the dip to black, as the HUD and captions have since 03c1683.
- **Captions, HUD and watermark stay on top.** They are placed inside the
  format's safe area. Marks aren't, and must never cover them.

## Redaction in source space

A redaction replaces pixels of the recording. It doesn't paint a box over the
output. This matters because the export reads around each pixel:

- the bicubic filter reads a 4×4 block of texels;
- the 180° shutter blends several camera positions along a zoom or pan;
- the reframe crop and the format change which part of the screen is visible.

An output-space box would get its edges wrong under all three: a zoom moving
quickly blurs the hidden pixels into view just outside the box. Changing pixels
in the source closes that. Everything later reads pixels that are already
redacted. The screenshot path does this already: `shotRender.ts` paints
redactions before the crop, "so a crop can never uncover a redacted pixel".

**How each renderer does it:**

- **GPU export:** one pre-pass per frame writes a redacted copy of the screen
  texture. Every later read (bicubic, motion blur, zoom) samples that copy. The
  redaction is never a check inside `sample_screen_*`, because a filter reading
  around the box would reach outside it.
- **Preview:** the redaction draws under the same camera transform as the
  picture, clipped to its rect. For pixelate and blur the cells are made by
  drawing that rect of the current video frame into a canvas one pixel per cell,
  then scaling it back up. The cost scales with the redacted area, not the frame.
- **ffmpeg fallback:** on the screen input, before scale and pad: `crop`, then
  scale down and up with `neighbor` (pixelate) or `boxblur` on the downscaled
  cells (blur), then `overlay` with `enable='between(t,a,b)'`.
- **A renderer that can't do a redaction refuses the export.** A redaction is
  never one of the optional "gaps" the consent dialog lets someone accept. Marks
  may be gaps; redactions may not.

**How strong it is:**

- **Same three styles as screenshots.** The cell size is from MARK_SPEC, in the
  pixels of the original recording (`vp.width`). The preview scales cells to its
  own size, so the proxy, the packed preview and the export show the same blocks.
- **Cells are always bigger than a line of text.** At least one line of UI text
  (≥ 14 px at 1600, as `docs/MARKS.md` says), so no glyph survives.
- **The grid is aligned to the picture.** It doesn't follow the box, so moving a
  redaction never reshuffles its blocks.
- **"Blur" is pixelate, then smoothed**, as in the screenshot editor, never a
  bare Gaussian. A bare Gaussian of text can be undone.
- **Order inside 3a:** pixelate and blur first, solid last, so a solid box is
  never softened by a neighbour.

**Where redaction doesn't apply.** These read the recording itself and show
unredacted pixels:

- the proxy and the packed preview;
- the filmstrip sprite (`filmstrip.rs`);
- the poster;
- the scrub hover card;
- the A/B hold (`\`).

Rules for those:

- **Inside the studio, redactions show everywhere a frame does.** Filmstrip
  tiles and the hover card get a solid box at each active redaction's rect. The
  A/B hold keeps redactions on: it compares effects, not privacy. A screen share
  of the editor then can't leak either.
- **Anything that leaves the app goes through a renderer.** That covers an
  export, a copied frame, a GIF and a share link.
- **The agent API is an exception.** The filmstrip route and the media files are
  raw, and `docs/AGENT-API.md` says so next to those routes.

## Edge cases

- **Cut away.** A mark whose whole span is trimmed or cut stays in the project.
  Its lane block is drawn hatched with "Cut from the export", and it isn't
  exported. If the cut is undone, it's back.
- **Across a cut.** A mark spanning a cut shows on both sides with no fade at
  the cut. It fades only at its own start and end, and in a dip-to-black
  transition.
- **Frame edges.** Spans snap outward to whole source frames: start floored, end
  ceiled at the take's fps. A redaction can never miss the first or last frame
  it overlaps. A test checks this at 24, 30 and 60 fps.
- **Monitor switches.** A screen mark or redaction belongs to its `monitor`.
  During the crossfade both monitors are visible, so each one's redactions apply
  to its own picture and its marks fade with it. After `lost_at_ms` a track has
  no picture, so nothing of it is drawn.
- **Format change.** A screen mark keeps pointing at the same content. If the
  reframe crop leaves it outside the frame, the editor flags it ("Off frame in
  Reels") instead of moving it. Frame marks are fractions of the frame rect, and
  their text uses the output frame's `u`.
- **Moving content.** v1 redactions are still rectangles with a time span. The
  editor shows the box over the scrub, so the user can see something slide out
  of it. Keyframed boxes are v2. Between keyframes they interpolate in source
  space, padded by one cell, so fast motion doesn't slip past.
- **Overlap.** Two redactions overlap safely because all of them apply to the
  source. A mark over a redaction draws above it (3b over 3a), so an arrow can
  point at a hidden field.
- **Takes with the cursor recorded in.** When `cursor_baked_in` is set, the
  cursor is part of the picture, so a redaction covers it like any other pixel.
  That is correct, and the editor says it.
- **Text.** Text marks use Geist, set as plain text and never markup, with the
  caption path's fallback for non-Latin scripts. A text mark wider than the frame
  wraps; it isn't cut off.
- **Degenerate marks.** A zero-size mark, or a span with `end_ms <= start_ms`,
  is dropped on save. Points are clamped to 0–1.
- **Undo.** A drag is one undo step through the editor's existing `coalesceKey`.
  Creating a mark and its first resize are separate steps.

## Editing (v1)

- **The Marks lane.** One lane under captions, the same height whether empty or
  full, so the timeline doesn't jump. A block is the mark's span. Dragging its
  ends trims it, and the edges snap to cuts, captions and the playhead.
- **Drawing.** While paused, the stage takes the screenshot editor's tools. A
  new mark starts at the playhead and lasts 3 s, or until the next cut if that
  comes sooner. Hit-testing undoes the camera transform and tilt (`untiltPoint`,
  `frameTiltAt`). A screen mark lands where the content is, not where the frame is.
- **While playing,** drawing is off. The hint says "Pause to draw".
- **Selection** shows handles on the stage and the block in the lane. Delete
  removes the mark. The inspector shows anchor, style and timing.

## Phases

1. **Pass-through for unknown fields.** Ship it in a release on its own.
2. **Redactions in all three renderers,** with the leak test and the frame-edge
   test. Only after that the studio lets people place them.
3. **Marks:** arrow, rect, ellipse, text, step and highlight, both anchors, in
   preview and GPU. The fallback draws frame marks (one PNG per mark, `overlay`
   with `enable` and an alpha fade). It names screen marks on a take with zooms
   as a gap.
4. **Later:** keyframed redaction boxes; `spotlight` and `pen`; redacting the
   camera; suggesting redactions from OCR. Live drawing during a take stays a
   maybe-later.

## Tests the build owes

- **Parity:** preview against GPU export for every mark kind, at two formats and
  in mid-zoom, held to the `scripts/shot-parity.ts` limits.
- **Leak:** the screen shows a pattern of colours that appear only inside the
  redacted rect. The take is rendered at zoom 2.5 with the shutter on, through a
  zoom-in, a pan and a reframe crop. No output pixel may be within tolerance of
  a hidden colour. The test runs on GPU and on the fallback.
- **Frame edges:** for each frame rate, the first and last frame a redaction
  overlaps are covered.
- **Round trip:** a project with `annotations` and an unknown future field loads
  and saves with both unchanged.
- **Monitors:** a two-monitor take with a redaction on each, through a switch.
  Neither picture shows its hidden colours during the crossfade.
