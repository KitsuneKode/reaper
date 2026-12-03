import { describe, expect, test } from "bun:test";
import {
  cursorClickScaleAndOpacity,
  cursorTrackOf,
  evaluateCamera,
  keystrokeAt,
  lowerBound,
  upperBound,
} from "../src/lib/spring";
import type { CursorSample, KeystrokeEvent } from "../src/lib/types";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function linearClickScaleAndOpacity(tMs: number, samples: CursorSample[]) {
  if (samples.length === 0) return { clickScale: 1, opacity: 1 };
  let clickScale = 1;
  for (const s of samples) {
    if (!s.clicked) continue;
    const dt = tMs - s.t_ms;
    if (dt >= -130 && dt <= 260) {
      const dip = dt < 0 ? 1 - clamp01(1 + dt / 130) * 0.2 : 0.8 + clamp01(dt / 260) * 0.2;
      clickScale = Math.min(clickScale, dip);
    }
  }
  let lastActiveMs = 0;
  let prevX: number | null = null;
  let prevY: number | null = null;
  for (const s of samples) {
    if (s.t_ms > tMs) break;
    const moved = prevX === null || prevY === null || Math.hypot(s.x - prevX, s.y - prevY) > 0.003;
    if (moved || s.clicked) {
      lastActiveMs = s.t_ms;
      prevX = s.x;
      prevY = s.y;
    }
  }
  const idleMs = Math.max(0, tMs - lastActiveMs);
  const opacity = idleMs <= 2500 ? 1 : clamp01(1 - (idleMs - 2500) / 450);
  return { clickScale, opacity };
}

function linearKeystrokeAt(tMs: number, keystrokes: KeystrokeEvent[]) {
  for (let i = keystrokes.length - 1; i >= 0; i--) {
    const ks = keystrokes[i];
    if (!ks) continue;
    const dt = tMs - ks.t_ms;
    if (dt >= 0 && dt <= 1400) return ks;
  }
  return null;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

function recording(seed: number, n: number): CursorSample[] {
  const r = rng(seed);
  const out: CursorSample[] = [];
  let t = 0;
  let x = 0.5;
  let y = 0.5;
  for (let i = 0; i < n; i++) {
    const idle = r() < 0.04;
    t += idle ? 1500 + Math.round(r() * 3000) : 8 + Math.round(r() * 24);
    if (r() < 0.7) {
      x = clamp01(x + (r() - 0.5) * 0.02);
      y = clamp01(y + (r() - 0.5) * 0.02);
    }
    out.push({ t_ms: t, x, y, clicked: r() < 0.05 });
  }
  return out;
}

describe("binary search helpers", () => {
  test("lower and upper bounds match a linear scan", () => {
    const xs = [0, 10, 10, 10, 20, 35, 35, 90];
    for (let v = -5; v <= 95; v += 2.5) {
      expect(lowerBound(xs, v)).toBe(xs.filter((x) => x < v).length);
      expect(upperBound(xs, v)).toBe(xs.filter((x) => x <= v).length);
    }
    expect(lowerBound([], 3)).toBe(0);
    expect(upperBound([], 3)).toBe(0);
  });
});

describe("indexed cursor evaluation", () => {
  test("click scale and idle fade match the linear reference", () => {
    for (const seed of [1, 7, 42, 1337]) {
      const samples = recording(seed, 1500);
      const end = (samples.at(-1)?.t_ms ?? 0) + 4000;
      const probes: number[] = [];
      for (let t = -200; t <= end; t += 7.3) probes.push(t);
      for (const s of samples.filter((c) => c.clicked)) {
        probes.push(s.t_ms - 130, s.t_ms - 129.5, s.t_ms, s.t_ms + 260, s.t_ms + 260.5);
      }
      for (const t of probes) {
        const fast = cursorClickScaleAndOpacity(t, samples);
        const slow = linearClickScaleAndOpacity(t, samples);
        expect(fast.clickScale).toBeCloseTo(slow.clickScale, 12);
        expect(fast.opacity).toBeCloseTo(slow.opacity, 12);
      }
    }
  }, 30_000);

  test("the index is built once per samples array", () => {
    const samples = recording(3, 200);
    expect(cursorTrackOf(samples)).toBe(cursorTrackOf(samples));
    expect(cursorTrackOf([...samples])).not.toBe(cursorTrackOf(samples));
  });

  test("an empty recording is fully visible and unscaled", () => {
    expect(cursorClickScaleAndOpacity(1000, [])).toEqual({ clickScale: 1, opacity: 1 });
  });

  test("keystroke lookup matches the reverse scan", () => {
    const keys: KeystrokeEvent[] = [
      { t_ms: 500, label: "A" },
      { t_ms: 900, label: "B" },
      { t_ms: 900, label: "C" },
      { t_ms: 4000, label: "D" },
      { t_ms: 4100, label: "E" },
    ];
    for (let t = 0; t <= 7000; t += 13) {
      expect(keystrokeAt(t, keys)).toBe(linearKeystrokeAt(t, keys));
      const cam = evaluateCamera(t, [], [], keys, false);
      expect(cam.activeKeystroke).toBe(linearKeystrokeAt(t, keys)?.label ?? null);
    }
    expect(keystrokeAt(100, [])).toBeNull();
  });
});
