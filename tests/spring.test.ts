import { describe, expect, test } from "bun:test";
import {
  activeCaptionAt,
  chapterTitleAt,
  cursorStyleAt,
  computeWebcamBubbleScale,
  cursorClickScaleAndOpacity,
  cursorTrackOf,
  evaluateCamera,
  evaluateZoomAt,
  formatPillTimer,
  formatTimecode,
  gradientVector,
  isRealClick,
  sampleCursorAt,
  skipCutAt,
  speedAtSourceMs,
  transitionOpacityAt,
  webcamLayoutAt,
} from "../src/lib/spring";
import {
  type CursorSample,
  DEFAULT_WEBCAM,
  type VideoTrimRange,
  type ZoomKeyframe,
} from "../src/lib/types";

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

  test("dwell samples never pulse the cursor or draw a click ripple", () => {
    const dwellOnly: CursorSample[] = [
      { t_ms: 0, x: 0.2, y: 0.2, clicked: false },
      { t_ms: 500, x: 0.2, y: 0.2, clicked: true, button: "dwell" },
      { t_ms: 1000, x: 0.2, y: 0.2, clicked: true, button: "dwell" },
    ];
    expect(cursorTrackOf(dwellOnly).clicksMs).toEqual([]);
    for (const t of [400, 500, 560, 700, 1000, 1100]) {
      expect(sampleCursorAt(t, dwellOnly, true).ripple).toBeNull();
      expect(cursorClickScaleAndOpacity(t, dwellOnly).clickScale).toBe(1);
      const cam = evaluateCamera(t, [], dwellOnly, [], true);
      expect(cam.rippleProgress).toBeNull();
      expect(cam.cursorClickScale).toBe(1);
    }
    expect(isRealClick({ clicked: true, button: "dwell" })).toBe(false);
    expect(isRealClick({ clicked: true, button: "left" })).toBe(true);
    expect(isRealClick({ clicked: true })).toBe(true);
    expect(isRealClick({ clicked: false, button: "left" })).toBe(false);
  });

  test("a real click next to a dwell still ripples from the real click", () => {
    const mixed: CursorSample[] = [
      { t_ms: 0, x: 0.2, y: 0.2, clicked: false },
      { t_ms: 400, x: 0.3, y: 0.3, clicked: true, button: "left" },
      { t_ms: 600, x: 0.3, y: 0.3, clicked: true, button: "dwell" },
      { t_ms: 1200, x: 0.4, y: 0.4, clicked: false },
    ];
    expect(cursorTrackOf(mixed).clicksMs).toEqual([400]);
    expect(sampleCursorAt(620, mixed, false).ripple).toBeCloseTo(220 / 550, 5);
    expect(cursorClickScaleAndOpacity(420, mixed).clickScale).toBeLessThan(1);
  });

  test("speed ramps, webcam layout keyframes, and active captions match shader logic", () => {
    const trim: VideoTrimRange = {
      start_ms: 0,
      end_ms: 10000,
      cuts: [],
      speed: 1,
      speed_ramps: [{ id: "r1", start_ms: 2000, end_ms: 5000, speed: 4 }],
    };
    expect(speedAtSourceMs(1000, trim)).toBe(1);
    expect(speedAtSourceMs(3000, trim)).toBe(4);
    expect(speedAtSourceMs(6000, trim)).toBe(1);

    const wc = {
      ...DEFAULT_WEBCAM,
      enabled: true,
      keyframes: [
        { id: "k1", start_ms: 0, end_ms: 2000, mode: "fullscreen" as const },
        { id: "k2", start_ms: 4000, end_ms: 6000, mode: "hidden" as const },
      ],
    };
    const fs = webcamLayoutAt(1920, 1080, wc, 1000, 1);
    expect(fs.w).toBeGreaterThan(1800);
    expect(fs.h).toBeGreaterThan(1000);
    const hidden = webcamLayoutAt(1920, 1080, wc, 5000, 1);
    expect(hidden.opacity).toBeLessThan(0.01);

    const cues = [
      {
        id: "c1",
        start_ms: 500,
        end_ms: 2500,
        text: "Hello Reaper",
        words: [
          { word: "Hello", start_ms: 500, end_ms: 1400 },
          { word: "Reaper", start_ms: 1400, end_ms: 2500 },
        ],
      },
    ];
    expect(activeCaptionAt(200, cues)).toBeNull();
    const active = activeCaptionAt(1800, cues);
    expect(active?.activeWord).toBe(1);
    expect(active?.alpha).toBeCloseTo(1, 3);
  });

  test("the preview cursor follows the recorded shape unless a style is forced", () => {
    const samples: CursorSample[] = [
      { t_ms: 0, x: 0.1, y: 0.1, clicked: false, shape: "text" },
      { t_ms: 500, x: 0.2, y: 0.2, clicked: false, shape: "hand" },
      { t_ms: 900, x: 0.3, y: 0.3, clicked: false, shape: "constructor" },
      { t_ms: 1200, x: 0.3, y: 0.3, clicked: false },
    ];
    expect(cursorStyleAt(-50, samples, "default")).toBe("ibeam");
    expect(cursorStyleAt(250, samples, undefined)).toBe("ibeam");
    expect(cursorStyleAt(500, samples, "default")).toBe("pointer");
    expect(cursorStyleAt(1000, samples, "default")).toBe("default");
    expect(cursorStyleAt(1300, samples, "default")).toBe("default");
    expect(cursorStyleAt(250, samples, "dot")).toBe("dot");
    expect(cursorStyleAt(250, [], "default")).toBe("default");
  });
});
