import type { RedactStyle, VideoAnnotation, VideoProject } from "../../lib/types";
import { redactionCellSizes, redactStyleOf } from "../annotations";

/**
 * Redactions as every renderer draws them: the twin of `reaper_core::redact` (a golden
 * fixture keeps the two equal). Boxes are fractions of the recorded picture, spans are on
 * the source clock snapped outward to whole frames plus one, and solid boxes come last.
 */
export interface Redaction {
  id: string;
  /** `[x0, y0, x1, y1]`, ordered and inside 0–1. */
  rect: [number, number, number, number];
  style: RedactStyle;
  fromMs: number;
  toMs: number;
  monitor: string | null;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Whether a mark is a redaction with a box and a span: what the renderers will draw. */
export function isRedaction(a: VideoAnnotation): boolean {
  return (
    a.kind === "blur" &&
    a.end_ms > a.start_ms &&
    Math.abs(clamp01(a.x2) - clamp01(a.x1)) > 0 &&
    Math.abs(clamp01(a.y2) - clamp01(a.y1)) > 0
  );
}

export function redactionsOf(p: Pick<VideoProject, "annotations" | "fps">): Redaction[] {
  const fps = Math.max(1, p.fps);
  const frame = 1000 / fps;
  const out: Redaction[] = [];
  for (const a of p.annotations ?? []) {
    if (!isRedaction(a)) continue;
    const first = Math.floor((a.start_ms * fps) / 1000);
    const last = Math.ceil((a.end_ms * fps) / 1000);
    out.push({
      id: a.id,
      rect: [
        clamp01(Math.min(a.x1, a.x2)),
        clamp01(Math.min(a.y1, a.y2)),
        clamp01(Math.max(a.x1, a.x2)),
        clamp01(Math.max(a.y1, a.y2)),
      ],
      style: redactStyleOf(a),
      fromMs: (first - 1) * frame,
      toMs: (last + 1) * frame,
      monitor: a.monitor ?? null,
    });
  }
  return out.toSorted((a, b) => Number(a.style === "solid") - Number(b.style === "solid"));
}

export function activeAt(list: readonly Redaction[], ms: number, monitor: string | null = null) {
  return list.filter(
    (r) =>
      ms >= r.fromMs &&
      ms < r.toMs &&
      (r.monitor === null || monitor === null || r.monitor === monitor),
  );
}

/** Columns and rows of the cell grid, counted in the recording's pixels. */
export function gridOf(style: RedactStyle, recW: number, recH: number): [number, number] {
  const sizes = redactionCellSizes(Math.max(1, recW), Math.max(1, recH));
  return style === "blur" ? sizes.blurCoarse : sizes.pixelate;
}

/** Where cell `k` of `n` starts in a span of `size` pixels (rounded like Rust). */
export function cellEdge(k: number, n: number, size: number): number {
  return Math.floor((2 * k * size + n) / (2 * Math.max(1, n)));
}

function cellOf(x: number, n: number, size: number): number {
  let k = Math.min(n - 1, Math.floor((x * n) / Math.max(1, size)));
  while (k > 0 && cellEdge(k, n, size) > x) k--;
  while (k + 1 < n && cellEdge(k + 1, n, size) <= x) k++;
  return k;
}

/** Cells `[c0, c1)` a box of pixels `[p0, p1)` touches, widened by `extra` each side. */
export function cellsOver(p0: number, p1: number, n: number, size: number, extra: number) {
  const c0 = Math.max(0, cellOf(p0, n, size) - extra);
  const c1 = Math.min(n, cellOf(Math.max(p0, p1 - 1), n, size) + 1 + extra);
  return [c0, c1] as const;
}

/** The covered pixels of a `w`×`h` picture, rounded outward. */
const lo = (f: number, n: number) => Math.min(n, Math.max(0, Math.floor(f * n)));
const hi = (f: number, n: number) => Math.min(n, Math.max(0, Math.ceil(f * n)));

export function pixelsOf(r: Redaction, w: number, h: number): [number, number, number, number] {
  return [lo(r.rect[0], w), lo(r.rect[1], h), hi(r.rect[2], w), hi(r.rect[3], h)];
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface PictureSource {
  /** What to read cells from, and where the recorded picture sits in it. */
  el: CanvasImageSource;
  region: [number, number, number, number];
}

let scratch: OffscreenCanvas | HTMLCanvasElement | null = null;

function scratchOf(w: number, h: number) {
  if (!scratch) {
    scratch =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(w, h)
        : Object.assign(document.createElement("canvas"), { width: w, height: h });
  }
  if (scratch.width < w) scratch.width = w;
  if (scratch.height < h) scratch.height = h;
  return scratch;
}

/**
 * Draws redactions over a recorded picture drawn at `dest` (`[x, y, w, h]` in the current
 * transform), reading cells from `src` one pixel per cell and scaling them back up, so the
 * cost follows the redacted area. Without a source (a filmstrip tile, an unready frame) or
 * for solid, the box is black. `bleed` widens the clip by that many recorded pixels to cover
 * the smoothing of a zoomed picture at the edge.
 */
export function drawRedactions(
  ctx: Ctx2D,
  list: readonly Redaction[],
  dest: [number, number, number, number],
  recW: number,
  recH: number,
  src: PictureSource | null,
  bleed = 1,
) {
  const [dx, dy, dw, dh] = dest;
  const sx = dw / Math.max(1, recW);
  const sy = dh / Math.max(1, recH);
  for (const r of list) {
    const [x0, y0, x1, y1] = pixelsOf(r, recW, recH);
    if (x1 <= x0 || y1 <= y0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      dx + (x0 - bleed) * sx,
      dy + (y0 - bleed) * sy,
      (x1 - x0 + 2 * bleed) * sx,
      (y1 - y0 + 2 * bleed) * sy,
    );
    ctx.clip();
    if (r.style === "solid" || !src) {
      ctx.fillStyle = "#000";
      ctx.fillRect(
        dx + (x0 - bleed) * sx,
        dy + (y0 - bleed) * sy,
        (x1 - x0 + 2 * bleed) * sx,
        (y1 - y0 + 2 * bleed) * sy,
      );
      ctx.restore();
      continue;
    }
    const blur = r.style === "blur";
    const [cols, rows] = gridOf(r.style, recW, recH);
    const extra = blur ? 1 : 0;
    const [cx0, cx1] = cellsOver(
      Math.max(0, x0 - bleed),
      Math.min(recW, x1 + bleed),
      cols,
      recW,
      extra,
    );
    const [cy0, cy1] = cellsOver(
      Math.max(0, y0 - bleed),
      Math.min(recH, y1 + bleed),
      rows,
      recH,
      extra,
    );
    const [gx0, gx1] = [cellEdge(cx0, cols, recW), cellEdge(cx1, cols, recW)];
    const [gy0, gy1] = [cellEdge(cy0, rows, recH), cellEdge(cy1, rows, recH)];
    const [nx, ny] = [cx1 - cx0, cy1 - cy0];
    const cells = scratchOf(nx, ny);
    const cctx = cells.getContext("2d") as Ctx2D | null;
    if (!cctx) {
      ctx.restore();
      continue;
    }
    const [rx, ry, rw, rh] = src.region;
    const kx = rw / recW;
    const ky = rh / recH;
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = "high";
    cctx.clearRect(0, 0, nx, ny);
    cctx.drawImage(
      src.el,
      rx + gx0 * kx,
      ry + gy0 * ky,
      (gx1 - gx0) * kx,
      (gy1 - gy0) * ky,
      0,
      0,
      nx,
      ny,
    );
    ctx.imageSmoothingEnabled = blur;
    ctx.drawImage(
      cells,
      0,
      0,
      nx,
      ny,
      dx + gx0 * sx,
      dy + gy0 * sy,
      (gx1 - gx0) * sx,
      (gy1 - gy0) * sy,
    );
    ctx.restore();
  }
}
