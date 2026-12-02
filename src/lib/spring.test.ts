import { describe, expect, test } from "bun:test";
import {
  evaluateCamera,
  evaluateZoomAt,
  formatPillTimer,
  formatTimecode,
  sampleCursorAt,
} from "./spring";
import type { CursorSample, ZoomKeyframe } from "./types";

describe("Reaper camera spring & auto-zoom evaluator", () => {
  const zooms: ZoomKeyframe[] = [
    {
      id: "z1",
      start_ms: 1000,
      end_ms: 3000,
      target_x: 0.75,
      target_y: 0.25,
      scale: 1.8,
      easing: "smooth",
    },
  ];
  const samples: CursorSample[] = [
    { t_ms: 0, x: 0.2, y: 0.2, clicked: false },
    { t_ms: 1000, x: 0.75, y: 0.25, clicked: true, button: "left" },
    { t_ms: 2000, x: 0.8, y: 0.3, clicked: false },
  ];

  test("ramps zoom smoothly into and out of keyframes", () => {
    expect(evaluateZoomAt(500, zooms).scale).toBe(1);
    const mid = evaluateZoomAt(2000, zooms);
    expect(mid.scale).toBeCloseTo(1.8, 3);
    expect(mid.cx).toBeCloseTo(0.75, 3);
    expect(mid.cy).toBeCloseTo(0.25, 3);
    expect(evaluateZoomAt(3500, zooms).scale).toBe(1);
  });

  test("interpolates cursor and triggers click ripple window", () => {
    const atClick = sampleCursorAt(1200, samples, true);
    expect(atClick.ripple).not.toBeNull();
    expect(atClick.ripple!).toBeGreaterThan(0);
    expect(atClick.ripple!).toBeLessThan(1);
    expect(sampleCursorAt(1900, samples, true).ripple).toBeNull();
  });

  test("evaluates full camera with keystroke overlay and formats timers", () => {
    const cam = evaluateCamera(1200, zooms, samples, [{ t_ms: 1000, label: "Super + R" }], true);
    expect(cam.activeKeystroke).toBe("Super + R");
    expect(cam.scale).toBeGreaterThan(1);
    expect(formatTimecode(4250)).toBe("00:04.2");
    expect(formatPillTimer(65000)).toBe("1:05");
  });
});
