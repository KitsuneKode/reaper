import { evaluateZoomAt, sampleCursorAt } from "./spring";
import type { CursorSample, ZoomKeyframe } from "./types";

export const REFRAME_STEP_MS = 20;
const ZOOM_ENGAGE = 0.2;
const DEAD_ZONE = 0.18;
const SPRING = { k: 200, c: 40, m: 2.25 };

export interface ReframeTrack {
  startMs: number;
  xs: Float64Array;
  ys: Float64Array;
}

const EMPTY = new Float64Array(0);

function step(state: { value: number; velocity: number }, target: number, dt: number): number {
  const accel = (-SPRING.k * (state.value - target) - SPRING.c * state.velocity) / SPRING.m;
  state.velocity += accel * dt;
  state.value += state.velocity * dt;
  return state.value;
}

function clampAxis(v: number, span: number): number {
  return Math.max(span / 2, Math.min(1 - span / 2, v));
}

function follow(anchor: number, t: number, dead: number): number {
  if (t > anchor + dead) return t - dead;
  if (t < anchor - dead) return t + dead;
  return anchor;
}

export function buildReframeTrack(
  startMs: number,
  endMs: number,
  zooms: readonly ZoomKeyframe[],
  samples: readonly CursorSample[],
  view: readonly [number, number],
): ReframeTrack {
  if (view[0] >= 1 - 1e-9 && view[1] >= 1 - 1e-9) return { startMs, xs: EMPTY, ys: EMPTY };
  const sorted = samples.toSorted((a, b) => a.t_ms - b.t_ms);
  const zoomList = [...zooms];
  const target = (t: number): [number, number, number] => {
    const z = evaluateZoomAt(t, zoomList);
    const c = sorted.length === 0 ? { x: 0.5, y: 0.5 } : sampleCursorAt(t, sorted, false);
    const e = Math.max(0, Math.min(1, (z.scale - 1) / ZOOM_ENGAGE));
    return [c.x + (z.cx - c.x) * e, c.y + (z.cy - c.y) * e, e];
  };
  const steps = Math.ceil(Math.max(0, endMs - startMs) / REFRAME_STEP_MS) + 1;
  const [tx0, ty0] = target(startMs);
  let ax = clampAxis(tx0, view[0]);
  let ay = clampAxis(ty0, view[1]);
  const sx = { value: ax, velocity: 0 };
  const sy = { value: ay, velocity: 0 };
  const xs = new Float64Array(steps);
  const ys = new Float64Array(steps);
  xs[0] = ax;
  ys[0] = ay;
  const dt = REFRAME_STEP_MS / 1000;
  for (let i = 1; i < steps; i++) {
    const [tx, ty, e] = target(startMs + i * REFRAME_STEP_MS);
    ax = clampAxis(follow(ax, tx, view[0] * DEAD_ZONE * (1 - e)), view[0]);
    ay = clampAxis(follow(ay, ty, view[1] * DEAD_ZONE * (1 - e)), view[1]);
    xs[i] = clampAxis(step(sx, ax, dt), view[0]);
    ys[i] = clampAxis(step(sy, ay, dt), view[1]);
  }
  return { startMs, xs, ys };
}

export function reframeAt(track: ReframeTrack, tMs: number): [number, number] {
  const n = track.xs.length;
  if (n === 0) return [0.5, 0.5];
  const f = Math.max(0, Math.min(n - 1, (tMs - track.startMs) / REFRAME_STEP_MS));
  const i = Math.min(n - 1, Math.floor(f));
  const j = Math.min(n - 1, i + 1);
  const u = f - i;
  const x0 = track.xs[i] ?? 0.5;
  const y0 = track.ys[i] ?? 0.5;
  return [x0 + ((track.xs[j] ?? x0) - x0) * u, y0 + ((track.ys[j] ?? y0) - y0) * u];
}

export function viewRectAt(
  track: ReframeTrack,
  tMs: number,
  view: readonly [number, number],
): [number, number, number, number] {
  const [cx, cy] = reframeAt(track, tMs);
  return [cx - view[0] / 2, cy - view[1] / 2, view[0], view[1]];
}

interface TrackKey {
  start: number;
  end: number;
  vw: number;
  vh: number;
  zooms: readonly ZoomKeyframe[];
  samples: readonly CursorSample[];
  track: ReframeTrack;
}

const CACHE_SIZE = 4;
const cache: TrackKey[] = [];

export function reframeTrackFor(
  startMs: number,
  endMs: number,
  zooms: readonly ZoomKeyframe[],
  samples: readonly CursorSample[],
  view: readonly [number, number],
): ReframeTrack {
  const hit = cache.find(
    (c) =>
      c.start === startMs &&
      c.end === endMs &&
      c.vw === view[0] &&
      c.vh === view[1] &&
      c.zooms === zooms &&
      c.samples === samples,
  );
  if (hit) return hit.track;
  const track = buildReframeTrack(startMs, endMs, zooms, samples, view);
  cache.unshift({ start: startMs, end: endMs, vw: view[0], vh: view[1], zooms, samples, track });
  cache.length = Math.min(cache.length, CACHE_SIZE);
  return track;
}
