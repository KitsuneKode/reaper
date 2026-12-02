import { describe, expect, test } from "bun:test";
import {
  chapterTitleAt,
  computeWebcamBubbleScale,
  evaluateCamera,
  evaluateZoomAt,
  formatPillTimer,
  formatTimecode,
  gradientVector,
  sampleCursorAt,
  skipCutAt,
  transitionOpacityAt,
} from "../src/lib/spring";
import type { CursorSample, ZoomKeyframe } from "../src/lib/types";

describe("Reaper spring & camera motion", () => {
  test("evaluateZoomAt smoothly ramps in, holds at peak, and eases out", () => {
    const zooms: ZoomKeyframe[] = [
      {
        id: "z1",
        start_ms: 1000,
        end_ms: 4000,
        target_x: 0.8,
        target_y: 0.3,
        scale: 2.0,
        easing: "smooth",
      },
    ];
    expect(evaluateZoomAt(500, zooms).scale).toBe(1);
    const mid = evaluateZoomAt(2500, zooms);
    expect(mid.scale).toBeCloseTo(2.0, 3);
    expect(mid.cx).toBeCloseTo(0.8, 3);
    expect(mid.cy).toBeCloseTo(0.3, 3);
    const ramp = evaluateZoomAt(1200, zooms);
    expect(ramp.scale).toBeGreaterThan(1.0);
    expect(ramp.scale).toBeLessThan(2.0);
    expect(evaluateZoomAt(4500, zooms).scale).toBe(1);
  });

  test("sampleCursorAt uses binary search and emits click ripples", () => {
    const samples: CursorSample[] = [
      { t_ms: 0, x: 0.1, y: 0.1, clicked: false },
      { t_ms: 500, x: 0.5, y: 0.5, clicked: true },
      { t_ms: 1000, x: 0.9, y: 0.8, clicked: false },
    ];
    const atClick = sampleCursorAt(610, samples, true);
    expect(atClick.ripple).not.toBeNull();
    expect(atClick.ripple!).toBeGreaterThan(0.15);
    expect(atClick.ripple!).toBeLessThan(0.25);
    expect(atClick.x).toBeGreaterThan(0.5);
    expect(atClick.x).toBeLessThan(0.9);
  });

  test("computeWebcamBubbleScale shrinks smoothly during zoom blocks", () => {
    expect(computeWebcamBubbleScale(1.0, true)).toBe(1);
    expect(computeWebcamBubbleScale(1.85, false)).toBe(1);
    const shrunk = computeWebcamBubbleScale(1.85, true);
    expect(shrunk).toBeCloseTo(0.68, 2);
  });

  test("skipCutAt, chapterTitleAt, and transitionOpacityAt work deterministically", () => {
    expect(skipCutAt(2500, [[2000, 3400]])).toBe(3400);
    expect(skipCutAt(1200, [[2000, 3400]])).toBe(1200);
    expect(
      chapterTitleAt(
        2100,
        [
          { t_ms: 0, title: "Intro" },
          { t_ms: 1700, title: "Auto-Zoom" },
        ],
        [],
      ),
    ).toBe("Auto-Zoom");
    expect(transitionOpacityAt(0, 0, 5000, "fade")).toBe(0);
    expect(transitionOpacityAt(2500, 0, 5000, "fade")).toBe(1);
    expect(transitionOpacityAt(0, 0, 5000, "cut")).toBe(1);
  });

  test("gradientVector and timecode formatters produce deterministic outputs", () => {
    const [x0, y0, x1, y1] = gradientVector(1000, 500, 135);
    expect(x1).toBeGreaterThan(x0);
    expect(y1).toBeGreaterThan(y0);
    expect(formatTimecode(65400)).toBe("01:05.4");
    expect(formatPillTimer(5200)).toBe("0:05");
    const cam = evaluateCamera(
      2000,
      [],
      [{ t_ms: 0, x: 0.25, y: 0.75, clicked: false }],
      [{ t_ms: 1500, label: "Super + R" }],
      true,
    );
    expect(cam.activeKeystroke).toBe("Super + R");
    expect(cam.cursorX).toBe(0.25);
  });
});
