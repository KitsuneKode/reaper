# Export Parity & Audio DSP

## User Behavior
Default export produces a universally playable 1080p 16:9 H.264 (`yuv420p` + AAC + `faststart`) video with cursor, click ripples, smooth zooms, browser chrome, and synced audio across NVIDIA, AMD VA-API, Intel QSV, software x264, and GIF.

## How to Drive
- `cargo test -p reaper-render -p reaper-audio -p reaper-scene`
- `cargo test -p reaper-core export::`
- `bun test tests/scene-golden.test.ts tests/canvasGeometry.test.ts`

## Expected Evidence
- Strict `naga` WGSL validation + ABI parity test passes.
- `resolve_canvas_dims` matches Studio `resolveCanvasSize` for `16:9`, `1:1`, `4:5`, `9:16`, and `auto`.
- `reaper-render` handles GIF without dropping the cursor, and propagates real audio mix errors instead of silently producing muted video.

## Failure Signals
- Silent fallback to cursor-less FFmpeg graph when `reaper-render` fails.
- HEVC export missing `-tag:v hvc1` or non-standard aspect dimensions.
