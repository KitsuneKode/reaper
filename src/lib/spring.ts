import type { CursorSample, EasingStyle, KeystrokeEvent, ZoomKeyframe } from "./types";

export interface CameraState {
  scale: number;
  centerX: number;
  centerY: number;
  cursorX: number;
  cursorY: number;
  rippleProgress: number | null;
  activeKeystroke: string | null;
}

function easeCurve(t: number, style: EasingStyle): number {
  const x = Math.max(0, Math.min(1, t));
  if (style === "quick") {
    return 1 - Math.pow(1 - x, 4);
  }
  if (style === "mellow") {
    return x * x * (3 - 2 * x);
  }
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function evaluateZoomAt(tMs: number, zooms: ZoomKeyframe[]): { scale: number; cx: number; cy: number } {
  let scale = 1;
  let cx = 0.5;
  let cy = 0.5;
  for (const z of zooms) {
    const dur = Math.max(200, z.end_ms - z.start_ms);
    const ramp = Math.min(480, dur * 0.32);
    if (tMs < z.start_ms || tMs > z.end_ms) continue;
    let weight = 1;
    if (tMs < z.start_ms + ramp) {
      weight = easeCurve((tMs - z.start_ms) / ramp, z.easing);
    } else if (tMs > z.end_ms - ramp) {
      weight = easeCurve((z.end_ms - tMs) / ramp, z.easing);
    }
    const candidateScale = 1 + (z.scale - 1) * weight;
    if (candidateScale > scale) {
      scale = candidateScale;
      cx = 0.5 + (z.target_x - 0.5) * weight;
      cy = 0.5 + (z.target_y - 0.5) * weight;
    }
  }
  return { scale, cx, cy };
}

export function computeWebcamBubbleScale(zoomScale: number, autoShrink: boolean): number {
  if (!autoShrink || zoomScale <= 1.02) return 1;
  const zoomIntensity = Math.min(1, (zoomScale - 1) / 0.85);
  return 1 - zoomIntensity * 0.32;
}

export function skipCutAt(tMs: number, cuts: [number, number][]): number {
  for (const [start, end] of cuts) {
    if (tMs >= start && tMs < end) {
      return end;
    }
  }
  return tMs;
}

export function chapterTitleAt(
  tMs: number,
  chapters: { t_ms: number; title: string }[] | undefined,
  zooms: ZoomKeyframe[]
): string | null {
  if (chapters && chapters.length > 0) {
    let active: string | null = chapters[0].title;
    for (const ch of chapters) {
      if (ch.t_ms <= tMs) active = ch.title;
      else break;
    }
    return active;
  }
  const z = zooms.find((item) => tMs >= item.start_ms && tMs <= item.end_ms);
  return z ? `Zoom ${z.scale.toFixed(1)}×` : null;
}

export function transitionOpacityAt(
  tMs: number,
  startMs: number,
  endMs: number,
  transition: string | undefined
): number {
  if (transition !== "fade" && transition !== "dissolve") return 1;
  const fadeMs = Math.min(360, (endMs - startMs) * 0.18);
  if (fadeMs <= 10) return 1;
  if (tMs < startMs + fadeMs) {
    return Math.max(0, Math.min(1, (tMs - startMs) / fadeMs));
  }
  if (tMs > endMs - fadeMs) {
    return Math.max(0, Math.min(1, (endMs - tMs) / fadeMs));
  }
  return 1;
}

export function gradientVector(w: number, h: number, angleDeg: number): [number, number, number, number] {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const half = Math.abs(dx * w) * 0.5 + Math.abs(dy * h) * 0.5;
  return [cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half];
}

export function sampleCursorAt(
  tMs: number,
  samples: CursorSample[],
  smooth: boolean
): { x: number; y: number; ripple: number | null } {
  const n = samples.length;
  if (!n) return { x: 0.5, y: 0.5, ripple: null };

  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].t_ms <= tMs) lo = mid;
    else hi = mid - 1;
  }
  const idx = lo;
  const cur = samples[idx];
  const next = samples[Math.min(n - 1, idx + 1)];
  let x = cur.x;
  let y = cur.y;
  if (next.t_ms > cur.t_ms) {
    const f = Math.max(0, Math.min(1, (tMs - cur.t_ms) / (next.t_ms - cur.t_ms)));
    const w = smooth ? easeCurve(f, "smooth") : f;
    x = cur.x + (next.x - cur.x) * w;
    y = cur.y + (next.y - cur.y) * w;
  }

  let ripple: number | null = null;
  for (let i = idx; i >= 0; i--) {
    const dt = tMs - samples[i].t_ms;
    if (dt > 550) break;
    if (samples[i].clicked && dt >= 0) {
      ripple = dt / 550;
      break;
    }
  }
  return { x, y, ripple };
}

export function evaluateCamera(
  tMs: number,
  zooms: ZoomKeyframe[],
  samples: CursorSample[],
  keystrokes: KeystrokeEvent[],
  smoothCursor: boolean
): CameraState {
  const z = evaluateZoomAt(tMs, zooms);
  const c = sampleCursorAt(tMs, samples, smoothCursor);
  let activeKeystroke: string | null = null;
  for (let i = keystrokes.length - 1; i >= 0; i--) {
    const dt = tMs - keystrokes[i].t_ms;
    if (dt >= 0 && dt <= 1400) {
      activeKeystroke = keystrokes[i].label;
      break;
    }
  }
  return {
    scale: z.scale,
    centerX: z.cx,
    centerY: z.cy,
    cursorX: c.x,
    cursorY: c.y,
    rippleProgress: c.ripple,
    activeKeystroke,
  };
}

export function formatTimecode(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function formatPillTimer(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
