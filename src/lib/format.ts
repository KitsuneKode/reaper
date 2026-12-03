import type { FrameAspect, Reframe, VideoProject, WebcamConfig } from "./types";

export const BROWSER_BAR_RATIO = 0.026;
export const WATERMARK_SIZE = { width: 502, height: 148 } as const;
export const WATERMARK_HEIGHT = 0.06;
export const WATERMARK_MARGIN = 0.022;
export const STACK_CAMERA_SHARE = 0.38;
export const STACK_GAP = 0.012;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const SAFE_INSETS: Record<string, SafeInsets> = {
  reels: { top: 0.11, right: 0.12, bottom: 0.2, left: 0.055 },
  tiktok: { top: 0.07, right: 0.13, bottom: 0.2, left: 0.055 },
  shorts: { top: 0.1, right: 0.13, bottom: 0.2, left: 0.055 },
};

export function safeInsets(format: string | null | undefined): SafeInsets | null {
  return format && Object.hasOwn(SAFE_INSETS, format) ? (SAFE_INSETS[format] ?? null) : null;
}

type FixedAspect = Exclude<FrameAspect, "auto">;

export const BASE_CANVAS: Record<FixedAspect, { width: number; height: number }> = {
  "16:9": { width: 1920, height: 1080 },
  "21:9": { width: 2560, height: 1080 },
  "4:3": { width: 1440, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
  "9:16": { width: 1080, height: 1920 },
};

export function isFixedAspect(aspect: unknown): aspect is FixedAspect {
  return typeof aspect === "string" && Object.hasOwn(BASE_CANVAS, aspect);
}

export const toEven = (v: number) => Math.max(2, Math.floor(v / 2) * 2);

export interface Layout {
  outW: number;
  outH: number;
  pad: number;
  frame: Rect;
  barH: number;
  view: [number, number];
  camera: Rect | null;
  safe: Rect;
  scale: number;
}

export interface LayoutInput {
  width: number;
  height: number;
  padding: number;
  aspect: string;
  browserBar: boolean;
  reframe: Reframe;
  stackedCamera: boolean;
  format: string | null;
}

export function isStacked(webcam: Pick<WebcamConfig, "enabled" | "layout"> | undefined): boolean {
  return Boolean(webcam?.enabled && webcam.layout === "stack");
}

export function layoutInputOf(
  p: Pick<VideoProject, "width" | "height" | "frame" | "webcam" | "format">,
): LayoutInput {
  return {
    width: p.width,
    height: p.height,
    padding: p.frame.padding,
    aspect: p.frame.aspect,
    browserBar: p.frame.browser_bar === true,
    reframe: p.frame.reframe === "follow" ? "follow" : "fit",
    stackedCamera: isStacked(p.webcam),
    format: p.format ?? null,
  };
}

export function safeRect(outW: number, outH: number, format: string | null | undefined): Rect {
  const i = safeInsets(format);
  if (!i) return { x: 0, y: 0, w: outW, h: outH };
  const x = Math.round(i.left * outW);
  const y = Math.round(i.top * outH);
  return {
    x,
    y,
    w: outW - x - Math.round(i.right * outW),
    h: outH - y - Math.round(i.bottom * outH),
  };
}

export function baseLayout(input: LayoutInput): Layout {
  const srcW = Math.max(320, Math.floor(Math.max(1, input.width) / 2) * 2);
  const srcH = Math.max(180, Math.floor(Math.max(1, input.height) / 2) * 2);
  const pad = Math.floor(Math.max(0, Math.min(180, Math.round(input.padding))) / 2) * 2;
  const bar = input.browserBar;
  if (!isFixedAspect(input.aspect)) {
    const barH = bar ? Math.round(srcW * BROWSER_BAR_RATIO) : 0;
    const outW = toEven(srcW + pad * 2);
    const outH = toEven(srcH + barH + pad * 2);
    return {
      outW,
      outH,
      pad,
      frame: { x: pad, y: pad + barH, w: srcW, h: srcH },
      barH,
      view: [1, 1],
      camera: null,
      safe: safeRect(outW, outH, input.format),
      scale: 1,
    };
  }
  const { width: outW, height: outH } = BASE_CANVAS[input.aspect];
  const area: Rect = {
    x: pad,
    y: pad,
    w: Math.max(2, outW - pad * 2),
    h: Math.max(2, outH - pad * 2),
  };
  let camera: Rect | null = null;
  if (input.stackedCamera) {
    const camH = toEven(area.h * STACK_CAMERA_SHARE);
    const gap = toEven(Math.max(8, outH * STACK_GAP));
    camera = { x: area.x, y: area.y, w: area.w, h: camH };
    area.y += camH + gap;
    area.h = Math.max(2, area.h - camH - gap);
  }
  let frameW: number;
  let frameH: number;
  let barH: number;
  if (input.reframe === "follow") {
    frameW = toEven(area.w);
    barH = bar ? Math.round(frameW * BROWSER_BAR_RATIO) : 0;
    frameH = toEven(area.h - barH);
  } else {
    const chrome = bar ? srcW * BROWSER_BAR_RATIO : 0;
    const fit = Math.min(area.w / srcW, area.h / (srcH + chrome));
    frameW = toEven(srcW * fit);
    barH = bar ? Math.round(frameW * BROWSER_BAR_RATIO) : 0;
    frameH = Math.min(toEven(area.h - barH), toEven((frameW * srcH) / srcW + 1));
  }
  const frame: Rect = {
    x: area.x + Math.round((area.w - frameW) / 2),
    y: area.y + Math.round((area.h - frameH - barH) / 2) + barH,
    w: frameW,
    h: frameH,
  };
  let view: [number, number] = [1, 1];
  if (input.reframe === "follow") {
    const frameAspect = frameW / frameH;
    const srcAspect = srcW / srcH;
    view = srcAspect > frameAspect ? [frameAspect / srcAspect, 1] : [1, srcAspect / frameAspect];
  }
  return {
    outW,
    outH,
    pad,
    frame,
    barH,
    view,
    camera,
    safe: safeRect(outW, outH, input.format),
    scale: 1,
  };
}

const scaleRect = (r: Rect, k: number): Rect => ({
  x: Math.round(r.x * k),
  y: Math.round(r.y * k),
  w: toEven(r.w * k),
  h: toEven(r.h * k),
});

/** Mirrors `format::export_out_height`: the height an export asks `exportLayout` for. */
export function exportOutHeight(
  input: LayoutInput,
  canvasHeight: number | null | undefined,
  maxHeight: number | null | undefined,
): number | null {
  if (!isFixedAspect(input.aspect)) return maxHeight ?? null;
  if (canvasHeight || input.format) return canvasHeight ?? null;
  const short = Math.min(2160, Math.max(1080, Math.min(input.width, input.height)));
  const cap = maxHeight && maxHeight >= 240 ? Math.max(1080, maxHeight) : 2160;
  const k = Math.min(short, cap) / 1080;
  return k > 1 ? toEven(BASE_CANVAS[input.aspect].height * k) : null;
}

export function exportLayout(input: LayoutInput, outHeight: number | null | undefined): Layout {
  const base = baseLayout(input);
  const h = outHeight && outHeight >= 240 ? outHeight : null;
  let k = 1;
  if (h !== null && isFixedAspect(input.aspect)) k = toEven(h) / base.outH;
  else if (h !== null && h < base.frame.h) k = toEven(h) / base.frame.h;
  if (Math.abs(k - 1) < 1e-9) return base;
  const outW = toEven(base.outW * k);
  const outH = toEven(base.outH * k);
  return {
    outW,
    outH,
    pad: Math.round(base.pad * k),
    frame: scaleRect(base.frame, k),
    barH: Math.round(base.barH * k),
    view: base.view,
    camera: base.camera ? scaleRect(base.camera, k) : null,
    safe: safeRect(outW, outH, input.format),
    scale: k,
  };
}

export function bubbleRect(
  outW: number,
  outH: number,
  bounds: Rect,
  wc: Pick<WebcamConfig, "x" | "y" | "size">,
  shrink: number,
  margin = 8,
): Rect {
  const full = Math.round(outH * Math.max(0.1, Math.min(0.36, wc.size)));
  const place = (fraction: number, extent: number, lo: number, span: number) =>
    Math.max(lo + margin, Math.min(lo + span - full - margin, fraction * extent - full / 2));
  const fx = place(wc.x, outW, bounds.x, bounds.w);
  const fy = place(wc.y, outH, bounds.y, bounds.h);
  const size = full * Math.max(0.2, Math.min(1, shrink));
  return {
    x: fx + full / 2 > outW / 2 ? fx + full - size : fx,
    y: fy + full / 2 > outH / 2 ? fy + full - size : fy,
    w: size,
    h: size,
  };
}

export function watermarkRect(outW: number, outH: number, safe: Rect): Rect {
  const unit = Math.min(outW, outH);
  const h = Math.max(2, Math.round(unit * WATERMARK_HEIGHT));
  const w = Math.round((h * WATERMARK_SIZE.width) / WATERMARK_SIZE.height);
  const margin = Math.round(unit * WATERMARK_MARGIN);
  return { x: safe.x + safe.w - margin - w, y: safe.y + safe.h - margin - h, w, h };
}

export type MarkCamera = Pick<WebcamConfig, "enabled" | "layout" | "x" | "y" | "size">;

export function markRect(outW: number, outH: number, safe: Rect, webcam?: MarkCamera): Rect {
  const mark = watermarkRect(outW, outH, safe);
  if (!webcam?.enabled || isStacked(webcam)) return mark;
  const cam = bubbleRect(outW, outH, safe, webcam, 1);
  const gap = Math.round(Math.min(outW, outH) * WATERMARK_MARGIN);
  const around = { x: cam.x - gap, y: cam.y - gap, w: cam.w + gap * 2, h: cam.h + gap * 2 };
  if (!intersects(around, mark)) return mark;
  const left = Math.floor(cam.x - gap - mark.w);
  if (left >= safe.x + gap) return { ...mark, x: left };
  return { ...mark, y: Math.max(safe.y + gap, Math.floor(cam.y - gap - mark.h)) };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function liftClearOf(caption: Rect, mark: Rect | null, gap: number): Rect {
  return mark && intersects(caption, mark) ? { ...caption, y: mark.y - gap - caption.h } : caption;
}

export function placeInSafe(
  x: number,
  y: number,
  w: number,
  h: number,
  safe: Rect | null,
  room: number,
  unit: number,
): { x: number; y: number } {
  if (!safe) return { x, y };
  return {
    x: Math.min(Math.max(x, safe.x), Math.max(safe.x, safe.x + safe.w - w)),
    y: Math.max(Math.min(y, safe.y + safe.h - h - 12 * unit - room), safe.y + 12 * unit),
  };
}

export function hasWatermark(p: Pick<VideoProject, "watermark">, preference = true): boolean {
  return p.watermark ?? preference;
}
