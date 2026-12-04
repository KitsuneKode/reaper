import { monitorTransitionAt } from "../../lib/monitorTransition";
import type { RedactStyle, VideoAnnotation, VideoProject, VideoTrimRange } from "../../lib/types";
import {
  containedRect,
  type OutputGeometry,
  type PictureScene,
  pictureSceneAt,
  type TiltAffine,
  untiltPoint,
} from "../composite";

export type Rect = [number, number, number, number];

/** Where one recorded picture sits on the stage at a moment, in output pixels. */
export interface Placement {
  /** `[x, y, w, h]` of the whole recorded picture before the tilt. */
  rect: Rect;
  tilt: TiltAffine | null;
  /** The monitor drawn there, on a take with several; null otherwise. */
  monitor: string | null;
}

/**
 * The recorded picture the stage shows at `tMs`, through the camera, the reframe crop, the
 * tilt and, on a take with several monitors, the one in view (letterboxed as it is drawn).
 */
export function placementAt(
  project: VideoProject,
  tMs: number,
  geo: OutputGeometry,
  scene: PictureScene = pictureSceneAt(project, tMs, geo),
): Placement {
  const { scale, u0, v0, fullW, fullH, focusX, focusY } = scene;
  const ox = geo.frameX + geo.frameW / 2 - scale * (u0 * fullW + focusX);
  const oy = geo.frameY + geo.frameH / 2 - scale * (v0 * fullH + focusY);
  let inner: Rect = [0, 0, fullW, fullH];
  let monitor: string | null = null;
  const frame = project.demo_mode ? null : monitorTransitionAt(project, tMs);
  const track = frame && project.monitor_tracks?.find((t) => t.name === frame.active);
  if (frame && track) {
    const layer = frame.layers.find((l) => l.monitor === frame.active);
    const [x, y, w, h] = containedRect(track.width, track.height, fullW, fullH);
    inner = [x + (layer?.dx ?? 0) * fullW, y + (layer?.dy ?? 0) * fullH, w, h];
    monitor = frame.active;
  }
  return {
    rect: [ox + scale * inner[0], oy + scale * inner[1], scale * inner[2], scale * inner[3]],
    tilt: scene.tiltAffine,
    monitor,
  };
}

/** A point of the recorded picture (0–1) on the stage, in output pixels. */
export function toStage(pl: Placement, u: number, v: number): { x: number; y: number } {
  const x = pl.rect[0] + u * pl.rect[2];
  const y = pl.rect[1] + v * pl.rect[3];
  const t = pl.tilt;
  if (!t) return { x, y };
  const dx = x - t.cx;
  const dy = y - t.cy;
  return { x: t.cx + t.a * dx + t.c * dy, y: t.cy + t.b * dx + t.d * dy };
}

/** The point of the recorded picture under a stage point, as fractions (not clamped). */
export function fromStage(pl: Placement, x: number, y: number): { u: number; v: number } {
  const flat = untiltPoint(pl.tilt, x, y);
  return {
    u: (flat.x - pl.rect[0]) / Math.max(1e-6, pl.rect[2]),
    v: (flat.y - pl.rect[1]) / Math.max(1e-6, pl.rect[3]),
  };
}

/** The corners of a box `[x0, y0, x1, y1]` on the stage, clockwise from the top left. */
export function stageCorners(pl: Placement, r: Rect) {
  return [
    toStage(pl, r[0], r[1]),
    toStage(pl, r[2], r[1]),
    toStage(pl, r[2], r[3]),
    toStage(pl, r[0], r[3]),
  ];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The part of the recorded picture inside the frame, as `[x0, y0, x1, y1]` fractions. */
export function visibleRect(pl: Placement, geo: OutputGeometry): Rect {
  const { frameX: fx, frameY: fy, frameW: W, frameH: H } = geo;
  const pts = [
    fromStage(pl, fx, fy),
    fromStage(pl, fx + W, fy),
    fromStage(pl, fx + W, fy + H),
    fromStage(pl, fx, fy + H),
  ];
  const us = pts.map((p) => clamp(p.u, 0, 1));
  const vs = pts.map((p) => clamp(p.v, 0, 1));
  return [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
}

/** How long a new redaction lasts, unless a cut or the out point comes first. */
export const NEW_MARK_MS = 3000;
/** The shortest span a redaction keeps, so its lane block stays grabbable. */
export const MIN_MARK_MS = 200;

/** Where a mark starting at `atMs` may run to: 3 s, or the next cut or the out point. */
export function newSpanAt(trim: VideoTrimRange, atMs: number): [number, number] | null {
  const start = Math.round(clamp(atMs, trim.start_ms, trim.end_ms));
  const inCut = trim.cuts.some(([a, b]) => start >= a && start < b);
  if (inCut) return null;
  const nextCut = trim.cuts.map(([a]) => a).filter((a) => a > start);
  const end = Math.min(start + NEW_MARK_MS, trim.end_ms, ...nextCut);
  return end - start >= MIN_MARK_MS ? [start, end] : null;
}

/** A new redaction at `atMs`, centred in the part of the picture in view. */
export function newRedaction(
  project: VideoProject,
  atMs: number,
  geo: OutputGeometry,
  id: string,
  style: RedactStyle = "pixelate",
): VideoAnnotation | null {
  const span = newSpanAt(project.trim, atMs);
  if (!span) return null;
  const pl = placementAt(project, span[0], geo);
  const [x0, y0, x1, y1] = visibleRect(pl, geo);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hw = Math.max(minSize(project.width), (x1 - x0) * 0.15);
  const hh = Math.max(minSize(project.height), (y1 - y0) * 0.08);
  return {
    id,
    kind: "blur",
    redact_style: style,
    x1: clamp(cx - hw, 0, 1),
    y1: clamp(cy - hh, 0, 1),
    x2: clamp(cx + hw, 0, 1),
    y2: clamp(cy + hh, 0, 1),
    color: "#000000",
    stroke_width: 0,
    start_ms: span[0],
    end_ms: span[1],
    anchor: "screen",
    ...(pl.monitor ? { monitor: pl.monitor } : {}),
  };
}

/** The smallest side a box keeps: 8 recorded pixels. */
export function minSize(px: number): number {
  return Math.min(1, 8 / Math.max(1, px));
}

export type Handle = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

/**
 * A box after a drag: `move` slides it by `(du, dv)` and keeps it inside the picture;
 * an edge or corner follows the pointer and never crosses the opposite side.
 */
export function dragRect(
  r: Rect,
  handle: Handle,
  du: number,
  dv: number,
  minW: number,
  minH: number,
): Rect {
  const [x0, y0, x1, y1] = r;
  if (handle === "move") {
    const dx = clamp(du, -x0, 1 - x1);
    const dy = clamp(dv, -y0, 1 - y1);
    return [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
  }
  let [a, b, c, d] = r;
  if (handle.includes("w")) a = clamp(x0 + du, 0, x1 - minW);
  if (handle.includes("e")) c = clamp(x1 + du, x0 + minW, 1);
  if (handle.includes("n")) b = clamp(y0 + dv, 0, y1 - minH);
  if (handle.includes("s")) d = clamp(y1 + dv, y0 + minH, 1);
  return [a, b, c, d];
}

/** A mark's box as `[x0, y0, x1, y1]`, ordered. */
export function rectOf(a: Pick<VideoAnnotation, "x1" | "y1" | "x2" | "y2">): Rect {
  return [Math.min(a.x1, a.x2), Math.min(a.y1, a.y2), Math.max(a.x1, a.x2), Math.max(a.y1, a.y2)];
}

/** `annotations` with mark `id` changed by `patch`. */
export function patchMark(
  list: readonly VideoAnnotation[],
  id: string,
  patch: Partial<VideoAnnotation>,
): VideoAnnotation[] {
  return list.map((a) => (a.id === id ? { ...a, ...patch } : a));
}

/** Whether a mark's whole span is trimmed or cut away, so it isn't exported. */
export function markCutAway(trim: VideoTrimRange, startMs: number, endMs: number): boolean {
  const lo = Math.max(startMs, trim.start_ms);
  const hi = Math.min(endMs, trim.end_ms);
  if (hi <= lo) return true;
  let at = lo;
  for (const [a, b] of trim.cuts.toSorted((p, q) => p[0] - q[0])) {
    if (a > at) break;
    at = Math.max(at, b);
    if (at >= hi) return true;
  }
  return false;
}
