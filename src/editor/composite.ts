import { drawCameraPlaceholder, drawDemoStudioFrame } from "../lib/artwork";
import { monitorTransitionAt } from "../lib/monitorTransition";
import {
  anchoredBubbleRect,
  type BubbleRect,
  computeWebcamBubbleScale,
  evaluateCamera,
  gradientVector,
  transitionOpacityAt,
} from "../lib/spring";
import {
  type BackdropConfig,
  DEFAULT_WEBCAM,
  type FrameAspect,
  type VideoProject,
} from "../lib/types";

export interface CanvasSize {
  width: number;
  height: number;
}

type FixedAspect = Exclude<FrameAspect, "auto">;

export const CANVAS_SIZES: Record<FixedAspect, CanvasSize> = {
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
  "9:16": { width: 1080, height: 1920 },
};

export const BROWSER_BAR_RATIO = 0.026;

const toEven = (v: number) => Math.max(2, Math.floor(v / 2) * 2);

function isFixedAspect(aspect: unknown): aspect is FixedAspect {
  return typeof aspect === "string" && Object.hasOwn(CANVAS_SIZES, aspect);
}

export function resolveCanvasSize(
  aspect: string | null | undefined,
  sourceW: number,
  sourceH: number,
): CanvasSize {
  if (isFixedAspect(aspect)) return { ...CANVAS_SIZES[aspect] };
  return { width: toEven(sourceW), height: toEven(sourceH) };
}

export function browserBarHeight(frameW: number): number {
  return Math.round(frameW * BROWSER_BAR_RATIO);
}

export interface OutputGeometry {
  outW: number;
  outH: number;
  pad: number;
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  barH: number;
}

export function outputGeometry(
  p: Pick<VideoProject, "width" | "height" | "frame">,
): OutputGeometry {
  const srcW = Math.max(320, Math.floor((p.width || 1920) / 2) * 2);
  const srcH = Math.max(180, Math.floor((p.height || 1080) / 2) * 2);
  const pad = Math.floor(Math.max(0, Math.min(180, Math.round(p.frame.padding))) / 2) * 2;
  const bar = p.frame.browser_bar === true;
  if (!isFixedAspect(p.frame.aspect)) {
    const barH = bar ? browserBarHeight(srcW) : 0;
    const out = resolveCanvasSize("auto", srcW + pad * 2, srcH + barH + pad * 2);
    return {
      outW: out.width,
      outH: out.height,
      pad,
      frameX: pad,
      frameY: pad + barH,
      frameW: srcW,
      frameH: srcH,
      barH,
    };
  }
  const { width: outW, height: outH } = CANVAS_SIZES[p.frame.aspect];
  const availW = Math.max(2, outW - pad * 2);
  const availH = Math.max(2, outH - pad * 2);
  const fit = Math.min(availW / srcW, availH / (srcH + (bar ? srcW * BROWSER_BAR_RATIO : 0)));
  const frameW = toEven(srcW * fit);
  const barH = bar ? browserBarHeight(frameW) : 0;
  const frameH = Math.min(toEven(availH - barH), toEven((frameW * srcH) / srcW + 1));
  return {
    outW,
    outH,
    pad,
    frameX: Math.round((outW - frameW) / 2),
    frameY: Math.round((outH - frameH - barH) / 2) + barH,
    frameW,
    frameH,
    barH,
  };
}

const TRAFFIC_LIGHTS = ["#FF5F57", "#FEBC2E", "#28C840"];

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface BrowserChrome {
  light: boolean;
  base: string;
  divider: string;
  pill: string;
}

const DARK_CHROME: BrowserChrome = {
  light: false,
  base: "#1C1C1F",
  divider: "rgba(255,255,255,0.08)",
  pill: "rgba(255,255,255,0.07)",
};

const LIGHT_CHROME: BrowserChrome = {
  light: true,
  base: "#EBEBEF",
  divider: "rgba(0,0,0,0.08)",
  pill: "rgba(0,0,0,0.07)",
};

function hexLuminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return null;
  const n = Number.parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

export function browserChromeFor(b: Pick<BackdropConfig, "color_a">): BrowserChrome {
  return (hexLuminance(b.color_a) ?? 0) > 0.65 ? LIGHT_CHROME : DARK_CHROME;
}

function drawBrowserBar(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  chrome: BrowserChrome,
  k: number,
) {
  const snap = (v: number) => Math.round(v * k) / k;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, [radius, radius, 0, 0]);
  ctx.fillStyle = chrome.base;
  ctx.fill();
  ctx.fillStyle = chrome.divider;
  ctx.fillRect(x, snap(y + h) - 1 / k, w, 1 / k);
  const dot = h * 0.13;
  const cy = y + h / 2;
  TRAFFIC_LIGHTS.forEach((color, i) => {
    ctx.beginPath();
    ctx.arc(x + Math.max(h * 0.62, radius * 0.7) + i * dot * 3.4, cy, dot, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  });
  const pillH = snap(h * 0.56);
  const pillW = snap(Math.min(w * 0.42, pillH * 18));
  ctx.beginPath();
  ctx.roundRect(snap(x + (w - pillW) / 2), snap(cy - pillH / 2), pillW, pillH, pillH / 2);
  ctx.fillStyle = chrome.pill;
  ctx.fill();
}

let halftoneTile: HTMLCanvasElement | null = null;

function getHalftoneTile(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (halftoneTile) return halftoneTile;
  const tile = document.createElement("canvas");
  tile.width = 16;
  tile.height = 16;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;
  tctx.fillStyle = "rgba(10, 10, 14, 0.14)";
  tctx.beginPath();
  tctx.arc(4, 4, 1.5, 0, Math.PI * 2);
  tctx.arc(12, 12, 1.5, 0, Math.PI * 2);
  tctx.fill();
  tctx.fillStyle = "rgba(255, 255, 255, 0.09)";
  tctx.beginPath();
  tctx.arc(12, 4, 1.0, 0, Math.PI * 2);
  tctx.arc(4, 12, 1.0, 0, Math.PI * 2);
  tctx.fill();
  halftoneTile = tile;
  return tile;
}

export function paintBackdrop(ctx: Ctx2D, w: number, h: number, b: BackdropConfig) {
  if (b.kind === "solid" || b.kind === "transparent") {
    ctx.fillStyle = b.kind === "solid" ? b.color_a : "#111113";
    ctx.fillRect(0, 0, w, h);
  } else {
    const [x0, y0, x1, y1] = gradientVector(w, h, b.angle);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, b.color_a);
    g.addColorStop(0.52, b.color_b);
    g.addColorStop(1, b.color_c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  if (b.halftone) {
    const tile = getHalftoneTile();
    if (tile) {
      const pattern = ctx.createPattern(tile, "repeat");
      if (pattern) {
        ctx.save();
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }
  }
}

export function webcamRectAt(project: VideoProject, tMs: number): BubbleRect | null {
  const wc = project.webcam ?? DEFAULT_WEBCAM;
  if (!wc.enabled) return null;
  const geo = outputGeometry(project);
  const cam = evaluateCamera(tMs, project.zooms, [], [], false);
  const shrink = computeWebcamBubbleScale(cam.scale, wc.auto_shrink_on_zoom);
  return anchoredBubbleRect(geo.outW, geo.outH, wc, shrink);
}

function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 6 * s;
  ctx.shadowOffsetY = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 20);
  ctx.lineTo(5.2, 15.2);
  ctx.lineTo(8.8, 23);
  ctx.lineTo(12.2, 21.5);
  ctx.lineTo(8.6, 13.8);
  ctx.lineTo(15.2, 13.8);
  ctx.closePath();
  ctx.fillStyle = "#0A0A0A";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

export interface CompositeMedia {
  video?: HTMLVideoElement | null;
  webcam?: HTMLVideoElement | null;
  monitors?: Record<string, HTMLVideoElement | null>;
}

function isReady(v: HTMLVideoElement | null | undefined): v is HTMLVideoElement {
  return Boolean(v && v.readyState >= 2 && v.videoWidth > 0);
}

function drawContained(ctx: CanvasRenderingContext2D, v: HTMLVideoElement, W: number, H: number) {
  const s = Math.min(W / v.videoWidth, H / v.videoHeight);
  const w = v.videoWidth * s;
  const h = v.videoHeight * s;
  ctx.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
}

function drawMonitorLayers(
  ctx: CanvasRenderingContext2D,
  project: VideoProject,
  tMs: number,
  monitors: Record<string, HTMLVideoElement | null>,
  W: number,
  H: number,
): boolean {
  const frame = monitorTransitionAt(project, tMs);
  if (!frame) return false;
  let drew = false;
  for (const layer of frame.layers) {
    const v = monitors[layer.monitor];
    if (!isReady(v) || layer.alpha <= 0.001) continue;
    ctx.save();
    ctx.globalAlpha *= layer.alpha;
    ctx.translate(layer.dx * W, layer.dy * H);
    drawContained(ctx, v, W, H);
    ctx.restore();
    drew = true;
  }
  return drew;
}

type Surface = OffscreenCanvas | HTMLCanvasElement;

interface StaticLayer {
  key: string;
  surface: Surface;
}

const staticLayers = new WeakMap<HTMLCanvasElement, StaticLayer>();

export function staticLayerKey(
  project: Pick<VideoProject, "width" | "height" | "frame" | "backdrop">,
  pixelW: number,
  pixelH: number,
): string {
  const { backdrop: b, frame: f } = project;
  return [
    pixelW,
    pixelH,
    project.width,
    project.height,
    b.kind,
    b.color_a,
    b.color_b,
    b.color_c,
    b.angle,
    b.halftone ? 1 : 0,
    f.aspect,
    f.padding,
    f.radius,
    f.shadow,
    f.browser_bar ? 1 : 0,
  ].join("|");
}

function createSurface(w: number, h: number): Surface | null {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(w, h);
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function surfaceContext(s: Surface): Ctx2D | null {
  return "convertToBlob" in s ? s.getContext("2d") : s.getContext("2d");
}

function paintStaticLayer(
  ctx: Ctx2D,
  project: VideoProject,
  geo: OutputGeometry,
  k: number,
  radius: number,
  alpha: number,
) {
  const { outW, outH, frameX: fx, frameY: fy, frameW: W, frameH: H, barH } = geo;
  paintBackdrop(ctx, outW, outH, project.backdrop);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (project.frame.shadow > 0) {
    ctx.shadowColor = `rgba(0,0,0,${0.18 + project.frame.shadow * 0.5})`;
    ctx.shadowBlur = project.frame.shadow * 64 * k;
    ctx.shadowOffsetY = project.frame.shadow * 22 * k;
  }
  ctx.beginPath();
  ctx.roundRect(fx, fy - barH, W, H + barH, radius);
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.restore();

  if (barH > 0) {
    ctx.save();
    ctx.globalAlpha = alpha;
    drawBrowserBar(ctx, fx, fy - barH, W, barH, radius, browserChromeFor(project.backdrop), k);
    ctx.restore();
  }
}

function blitStaticLayer(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  project: VideoProject,
  geo: OutputGeometry,
  k: number,
  radius: number,
): boolean {
  const key = staticLayerKey(project, canvas.width, canvas.height);
  let layer = staticLayers.get(canvas);
  if (layer?.key !== key) {
    const surface = layer?.surface ?? createSurface(canvas.width, canvas.height);
    const sctx = surface ? surfaceContext(surface) : null;
    if (!surface || !sctx) return false;
    if (surface.width !== canvas.width || surface.height !== canvas.height) {
      surface.width = canvas.width;
      surface.height = canvas.height;
    }
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, surface.width, surface.height);
    sctx.setTransform(k, 0, 0, k, 0, 0);
    sctx.imageSmoothingQuality = "high";
    paintStaticLayer(sctx, project, geo, k, radius, 1);
    layer = { key, surface };
    staticLayers.set(canvas, layer);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer.surface, 0, 0);
  ctx.restore();
  return true;
}

export function drawVideoComposite(
  canvas: HTMLCanvasElement,
  project: VideoProject,
  tMs: number,
  media: CompositeMedia = {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const geo = outputGeometry(project);
  const { outW, outH, frameX: fx, frameY: fy, frameW: W, frameH: H, barH } = geo;
  const k = canvas.width / outW;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingQuality = "high";

  const samples = project.telemetry?.samples ?? [];
  const keys = project.telemetry?.keystrokes ?? [];
  const cam = evaluateCamera(tMs, project.zooms, samples, keys, project.smooth_cursor);
  const alpha = transitionOpacityAt(
    tMs,
    project.trim.start_ms,
    project.trim.end_ms,
    project.transition,
  );
  const radius = Math.max(0, Math.min(project.frame.radius, W / 2, H / 2));

  if (alpha < 0.999 || !blitStaticLayer(canvas, ctx, project, geo, k, radius))
    paintStaticLayer(ctx, project, geo, k, radius, alpha);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.roundRect(fx, fy, W, H, barH > 0 ? [0, 0, radius, radius] : radius);
  ctx.clip();

  const s = Math.max(1, cam.scale);
  const halfW = W / (2 * s);
  const halfH = H / (2 * s);
  const focusX = Math.max(halfW, Math.min(W - halfW, cam.centerX * W));
  const focusY = Math.max(halfH, Math.min(H - halfH, cam.centerY * H));
  ctx.translate(fx + W / 2, fy + H / 2);
  ctx.scale(s, s);
  ctx.translate(-focusX, -focusY);

  const vid = media.video;
  const drewMonitors =
    !project.demo_mode && media.monitors
      ? drawMonitorLayers(ctx, project, tMs, media.monitors, W, H)
      : false;
  if (drewMonitors) {
    ctx.globalAlpha = alpha;
  } else if (isReady(vid) && !project.demo_mode) {
    ctx.drawImage(vid, 0, 0, W, H);
  } else if (project.demo_mode) {
    drawDemoStudioFrame(ctx, W, H, tMs);
  } else {
    ctx.fillStyle = "#0B0B0D";
    ctx.fillRect(0, 0, W, H);
  }

  if (samples.length > 0) {
    const cx = cam.cursorX * W;
    const cy = cam.cursorY * H;
    const unit = H / 1080;
    if (project.click_ripples && cam.rippleProgress !== null) {
      const p = cam.rippleProgress;
      const eased = 1 - (1 - p) ** 3;
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${(1 - p) * 0.85})`;
      ctx.fillStyle = `rgba(255,255,255,${(1 - p) * 0.14})`;
      ctx.lineWidth = 2 * unit;
      ctx.beginPath();
      ctx.arc(cx, cy, (8 + eased * 26) * unit * project.cursor_scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (!project.cursor_baked_in && cam.cursorOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = alpha * cam.cursorOpacity;
      drawCursor(ctx, cx, cy, unit * 1.45 * project.cursor_scale * cam.cursorClickScale);
      ctx.restore();
    }
  }
  ctx.restore();

  const wc = project.webcam ?? DEFAULT_WEBCAM;
  if (wc.enabled) {
    const shrink = computeWebcamBubbleScale(cam.scale, wc.auto_shrink_on_zoom);
    const r = anchoredBubbleRect(outW, outH, wc, shrink);
    const corner =
      wc.shape === "circle" ? r.size / 2 : wc.shape === "squircle" ? r.size * 0.28 : r.size * 0.14;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(0,0,0,0.4)";
    ctx.shadowBlur = 24 * k;
    ctx.shadowOffsetY = 8 * k;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.size, r.size, corner);
    ctx.fillStyle = "#151517";
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.size, r.size, corner);
    ctx.clip();
    const cropZoom = Math.max(1, Math.min(2.5, wc.crop_zoom ?? 1));
    const cropX = Math.max(-0.5, Math.min(0.5, wc.crop_x ?? 0));
    const cropY = Math.max(-0.5, Math.min(0.5, wc.crop_y ?? 0));
    const cx = r.x + r.size / 2;
    const cy = r.y + r.size / 2;
    ctx.translate(cx + cropX * r.size * (cropZoom - 1), cy + cropY * r.size * (cropZoom - 1));
    ctx.scale(cropZoom, cropZoom);
    ctx.translate(-cx, -cy);
    const wv = media.webcam;
    if (wv && wv.readyState >= 2 && wv.videoWidth > 0) {
      const side = Math.min(wv.videoWidth, wv.videoHeight);
      const sx = (wv.videoWidth - side) / 2;
      const sy = (wv.videoHeight - side) / 2;
      if (wc.mirror) {
        ctx.translate(r.x + r.size, r.y);
        ctx.scale(-1, 1);
        ctx.drawImage(wv, sx, sy, side, side, 0, 0, r.size, r.size);
      } else {
        ctx.drawImage(wv, sx, sy, side, side, r.x, r.y, r.size, r.size);
      }
    } else {
      drawCameraPlaceholder(ctx, r.x, r.y, r.size);
    }
    ctx.restore();

    if (wc.border) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.roundRect(r.x + 0.75, r.y + 0.75, r.size - 1.5, r.size - 1.5, Math.max(0, corner - 0.75));
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  if (project.show_keystrokes && cam.activeKeystroke && cam.keystrokeAlpha > 0.005) {
    const unit = H / 1080;
    const fs = Math.round(22 * unit);
    ctx.save();
    ctx.globalAlpha = alpha * cam.keystrokeAlpha;
    ctx.font = `600 ${fs}px "Geist Variable", "Geist", ui-sans-serif, system-ui, sans-serif`;
    const tw = ctx.measureText(cam.activeKeystroke).width + fs * 1.6;
    const th = fs * 2;
    const kx = fx + (W - tw) / 2;
    const ky = fy + H - th - 36 * unit;
    ctx.fillStyle = "rgba(12,12,14,0.88)";
    ctx.beginPath();
    ctx.roundRect(kx, ky, tw, th, th / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = Math.max(1, unit);
    ctx.stroke();
    ctx.fillStyle = "#FAFAFA";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(cam.activeKeystroke, kx + tw / 2, ky + th / 2 + 1);
    ctx.restore();
  }
}
