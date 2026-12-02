import { describe, expect, test } from "bun:test";
import {
  anchoredBubbleRect,
  evaluateZoomAt,
  logLerp,
  sampleCursorAt,
  springProgress,
} from "../src/lib/spring";
import type { CursorSample, ZoomKeyframe } from "../src/lib/types";

describe("critically damped zoom ramps", () => {
  test("springProgress starts at 0, ends at 1 and never overshoots", () => {
    for (const style of ["quick", "smooth", "mellow"] as const) {
      expect(springProgress(0, style)).toBe(0);
      expect(springProgress(1, style)).toBeCloseTo(1, 6);
      let prev = 0;
      for (let i = 1; i <= 50; i++) {
        const v = springProgress(i / 50, style);
        expect(v).toBeGreaterThanOrEqual(prev);
        expect(v).toBeLessThanOrEqual(1);
        prev = v;
      }
    }
  });

  test("zoom scale interpolates in log space", () => {
    expect(logLerp(1, 4, 0.5)).toBeCloseTo(2, 6);
    const zooms: ZoomKeyframe[] = [
      {
        id: "z",
        start_ms: 0,
        end_ms: 4000,
        target_x: 0.5,
        target_y: 0.5,
        scale: 4,
        easing: "smooth",
      },
    ];
    const ramp = evaluateZoomAt(150, zooms);
    const w = springProgress(150 / 520, "smooth");
    expect(ramp.scale).toBeCloseTo(Math.exp(Math.log(4) * w), 6);
  });
});

describe("hermite cursor", () => {
  const samples: CursorSample[] = [
    { t_ms: 0, x: 0, y: 0, clicked: false },
    { t_ms: 100, x: 0.5, y: 0.5, clicked: false },
    { t_ms: 200, x: 1, y: 1, clicked: false },
    { t_ms: 300, x: 1, y: 1, clicked: false },
  ];

  test("passes through samples and stays inside the frame", () => {
    expect(sampleCursorAt(100, samples, true).x).toBeCloseTo(0.5, 6);
    for (let t = 0; t <= 300; t += 7) {
      const c = sampleCursorAt(t, samples, true);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(1);
    }
  });

  test("is continuous across sample boundaries", () => {
    const a = sampleCursorAt(99.9, samples, true).x;
    const b = sampleCursorAt(100.1, samples, true).x;
    expect(Math.abs(a - b)).toBeLessThan(0.01);
  });
});

describe("camera bubble anchoring", () => {
  test("shrinks toward its nearest corner", () => {
    const full = anchoredBubbleRect(1000, 600, { x: 0.9, y: 0.85, size: 0.2 }, 1);
    const half = anchoredBubbleRect(1000, 600, { x: 0.9, y: 0.85, size: 0.2 }, 0.5);
    expect(half.size).toBeCloseTo(full.size / 2, 6);
    expect(half.x + half.size).toBeCloseTo(full.x + full.size, 6);
    expect(half.y + half.size).toBeCloseTo(full.y + full.size, 6);
  });

  test("a top-left bubble keeps its top-left corner", () => {
    const full = anchoredBubbleRect(1000, 600, { x: 0.1, y: 0.15, size: 0.2 }, 1);
    const small = anchoredBubbleRect(1000, 600, { x: 0.1, y: 0.15, size: 0.2 }, 0.6);
    expect(small.x).toBeCloseTo(full.x, 6);
    expect(small.y).toBeCloseTo(full.y, 6);
  });
});
