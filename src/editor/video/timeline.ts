import { editSegments } from "../../lib/spring";
import type { VideoTrimRange, ZoomKeyframe } from "../../lib/types";
import type { OutputGeometry } from "../composite";
import { FILM_FRAMES, FILM_TRACK_H, SPEEDS, TL_ZOOM_MAX, TL_ZOOM_MIN, WAVE_H } from "./constants";

const TICK_STEPS = [250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000];

export function tickStep(durationMs: number, widthPx: number): { minor: number; major: number } {
  const pxPerMs = widthPx / Math.max(1, durationMs);
  const minor = TICK_STEPS.find((s) => s * pxPerMs >= 9) ?? 300000;
  const major = TICK_STEPS.find((s) => s >= minor * 4 && s * pxPerMs >= 64) ?? minor * 5;
  return { minor, major };
}

export function rulerLabel(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function peakIn(peaks: number[], a: number, b: number): number {
  const ia = Math.max(0, Math.floor(a * peaks.length));
  const ib = Math.min(peaks.length, Math.max(ia + 1, Math.floor(b * peaks.length)));
  let m = 0;
  for (let j = ia; j < ib; j++) m = Math.max(m, peaks[j] ?? 0);
  return m;
}

export interface Ruler {
  minorD: string;
  majorD: string;
  labels: number[];
}

export function buildRuler(totalDur: number, trackWidth: number): Ruler {
  const { minor, major } = tickStep(totalDur, trackWidth);
  const pxPerMs = trackWidth / Math.max(1, totalDur);
  let minorD = "";
  let majorD = "";
  const labels: number[] = [];
  for (let t = 0; t <= totalDur + 1; t += minor) {
    const x = Math.round(t * pxPerMs) + 0.5;
    if (t % major === 0) {
      majorD += `M${x} 13V24`;
      if (t < totalDur - 400) labels.push(t);
    } else {
      minorD += `M${x} 18V24`;
    }
  }
  return { minorD, majorD, labels };
}

export function buildWave(
  peaks: number[] | null,
  trimWidthPx: number,
  trim: Pick<VideoTrimRange, "start_ms" | "end_ms">,
  totalDur: number,
): { d: string; w: number } | null {
  if (!peaks || peaks.length === 0) return null;
  const n = Math.max(8, Math.floor(trimWidthPx / 3));
  const a0 = trim.start_ms / totalDur;
  const span = (trim.end_ms - trim.start_ms) / totalDur;
  let d = "";
  for (let i = 0; i < n; i++) {
    const m = peakIn(peaks, a0 + (i / n) * span, a0 + ((i + 1) / n) * span);
    const h = Math.max(1.5, m * WAVE_H);
    d += `M${i * 3 + 0.6} ${(WAVE_H - h).toFixed(2)}h1.8v${h.toFixed(2)}h-1.8z`;
  }
  return { d, w: n * 3 };
}

export function clampAspect(width: number, height: number): number {
  return Math.max(0.25, Math.min(4, width / Math.max(1, height)));
}

export function filmTileWidth(width: number, height: number): number {
  return Math.max(24, Math.round(FILM_TRACK_H * clampAspect(width, height)));
}

export function filmTimes(durationMs: number, count = FILM_FRAMES): number[] {
  const dur = Math.max(1, durationMs);
  return Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * dur);
}

export function filmTiles(trackWidth: number, tileW: number, frames: string[]): (string | null)[] {
  const n = Math.max(1, Math.ceil(trackWidth / Math.max(1, tileW)));
  return Array.from({ length: n }, (_, i) => {
    if (frames.length === 0) return null;
    const frac = Math.min(0.9999, ((i + 0.5) * tileW) / Math.max(1, trackWidth));
    return frames[Math.floor(frac * frames.length)] ?? null;
  });
}

export function cutsTotalMs(cuts: [number, number][]): number {
  return cuts.reduce((acc, [a, b]) => acc + Math.max(0, b - a), 0);
}

export function trimmedDurationMs(trim: VideoTrimRange): number {
  return editSegments(trim).reduce((acc, [a, b]) => acc + (b - a), 0);
}

export function silenceSummary(trim: VideoTrimRange, demo = false): string | null {
  const n = trim.cuts.length;
  if (n === 0) return null;
  const saved = (cutsTotalMs(trim.cuts) / 1000).toFixed(1);
  return `${demo ? "Sample: " : ""}${n} pause${n === 1 ? "" : "s"} marked · ${saved}s saved`;
}

export function isTrimDirty(trim: VideoTrimRange, durationMs: number): boolean {
  return trim.start_ms !== 0 || trim.end_ms !== durationMs || trim.cuts.length > 0;
}

export function nextSpeed(speed: number): number {
  return SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
}

export function clampTimelineZoom(z: number): number {
  return Math.max(TL_ZOOM_MIN, Math.min(TL_ZOOM_MAX, Math.round(z * 4) / 4));
}

export function steppedTimelineZoom(z: number, dir: 1 | -1, factor = 1.5): number {
  return clampTimelineZoom(dir > 0 ? z * factor : z / factor);
}

export function frameMs(fps: number): number {
  return 1000 / Math.max(1, Number.isFinite(fps) ? fps : 60);
}

export function frameStepTarget(ms: number, frames: number, fps: number): number {
  const f = frameMs(fps);
  return (Math.round(ms / f) + frames) * f;
}

export function reverseTarget(ms: number, cuts: [number, number][]): number {
  for (const [start, end] of cuts) {
    if (ms >= start && ms < end) return Math.max(0, start - 1);
  }
  return ms;
}

export function nextShuttle(
  cur: { dir: -1 | 0 | 1; rate: number },
  dir: -1 | 1,
  max: number,
): { dir: -1 | 1; rate: number } {
  return { dir, rate: cur.dir === dir ? Math.min(max, cur.rate * 2) : 1 };
}

export function wheelZoomAnchor(
  clientX: number,
  content: { left: number; width: number },
  viewportLeft: number,
): { frac: number; offset: number } {
  const frac = Math.max(0, Math.min(1, (clientX - content.left) / Math.max(1, content.width)));
  return { frac, offset: clientX - viewportLeft };
}

export function timelineZoomLabel(z: number): string {
  return `${z.toFixed(z % 1 === 0 ? 0 : 2)}×`;
}

export function pctOf(ms: number, totalDur: number): string {
  return `${(ms / Math.max(1, totalDur)) * 100}%`;
}

export function aimViewportStyle(zoom: ZoomKeyframe, geo: OutputGeometry) {
  const s = Math.max(1, zoom.scale);
  const vw = geo.frameW / s;
  const vh = geo.frameH / s;
  const cx = Math.max(vw / 2, Math.min(geo.frameW - vw / 2, zoom.target_x * geo.frameW));
  const cy = Math.max(vh / 2, Math.min(geo.frameH - vh / 2, zoom.target_y * geo.frameH));
  return {
    left: `${((geo.frameX + cx - vw / 2) / geo.outW) * 100}%`,
    top: `${((geo.frameY + cy - vh / 2) / geo.outH) * 100}%`,
    width: `${(vw / geo.outW) * 100}%`,
    height: `${(vh / geo.outH) * 100}%`,
  };
}

export type ZoomDragMode = "move" | "start" | "end";

export const MIN_ZOOM_MS = 300;

export interface ZoomBounds {
  start: number;
  end: number;
}

export function dragZoomRange(
  zoom: Pick<ZoomKeyframe, "start_ms" | "end_ms">,
  mode: ZoomDragMode,
  deltaMs: number,
  bounds: ZoomBounds,
): { start_ms: number; end_ms: number } {
  const lo = Math.max(0, bounds.start);
  const hi = Math.max(lo + MIN_ZOOM_MS, bounds.end);
  const len = Math.min(hi - lo, Math.max(MIN_ZOOM_MS, zoom.end_ms - zoom.start_ms));
  const d = Math.round(deltaMs);
  if (mode === "move") {
    const start = Math.min(Math.max(lo, zoom.start_ms + d), hi - len);
    return { start_ms: start, end_ms: start + len };
  }
  if (mode === "start") {
    const start = Math.min(Math.max(lo, zoom.start_ms + d), zoom.end_ms - MIN_ZOOM_MS);
    return { start_ms: start, end_ms: zoom.end_ms };
  }
  const end = Math.max(Math.min(hi, zoom.end_ms + d), zoom.start_ms + MIN_ZOOM_MS);
  return { start_ms: zoom.start_ms, end_ms: end };
}
