import { describe, expect, test } from "bun:test";
import {
  cursorClickScaleAndOpacity,
  editSegments,
  evaluateCamera,
  evaluateTransitionAt,
  evaluateZoomAt,
  outputDurationMs,
  skipCutAt,
  sourceToMixMs,
  sourceToOutputMs,
  speedAtSourceMs,
  timedSegments,
  ZOOM_MAX_SCALE,
} from "../src/lib/spring";
import type { CursorSample, EasingStyle, VideoTrimRange, ZoomKeyframe } from "../src/lib/types";
import golden from "./fixtures/scene-golden.json";

const EXACT = 9;

interface ZoomProbe {
  t_ms: number;
  expected_scale: number;
  expected_cx: number;
  expected_cy: number;
}

function expectZoom(zooms: ZoomKeyframe[], probe: ZoomProbe) {
  const z = evaluateZoomAt(probe.t_ms, zooms);
  expect(z.scale).toBeCloseTo(probe.expected_scale, EXACT);
  expect(z.cx).toBeCloseTo(probe.expected_cx, EXACT);
  expect(z.cy).toBeCloseTo(probe.expected_cy, EXACT);
}

describe("scene-golden parity vectors", () => {
  const zooms = golden.zooms as ZoomKeyframe[];
  const cuts = golden.cuts as [number, number][];

  test("zoom evaluation and cut skipping match golden fixture", () => {
    for (const probe of golden.probes) {
      expectZoom(zooms, probe);
      expect(skipCutAt(probe.t_ms, cuts)).toBe(probe.skip_ms);
    }
  });

  test("an instant zoom cuts in and out like the Rust scene", () => {
    const instant = golden.instant.zooms as ZoomKeyframe[];
    expect(instant.every((z) => z.instant)).toBe(true);
    for (const probe of golden.instant.probes) expectZoom(instant, probe);
  });

  test("quick, smooth and mellow match the mid-ramp probes", () => {
    expect(golden.easing_curves.map((c) => c.easing)).toEqual(["quick", "smooth", "mellow"]);
    for (const curve of golden.easing_curves) {
      const eased = zooms.map((z) => Object.assign({}, z, { easing: curve.easing as EasingStyle }));
      for (const t of [1100, 1200, 1350, 2700, 2900]) {
        expect(curve.probes.some((p) => p.t_ms === t)).toBe(true);
      }
      for (const probe of curve.probes) expectZoom(eased, probe);
    }
  });

  test("the highest scale wins an overlap and scale is clamped to 4", () => {
    const overlap = golden.overlap.zooms as ZoomKeyframe[];
    for (const probe of golden.overlap.probes) expectZoom(overlap, probe);
    expect(evaluateZoomAt(5500, overlap)).toEqual({ scale: ZOOM_MAX_SCALE, cx: 1, cy: 0 });
  });

  test("cut, fade, dissolve and zoom-punch transitions match golden fixture", () => {
    expect(golden.transitions.length).toBeGreaterThan(0);
    for (const c of golden.transitions) {
      const trim = c.trim as VideoTrimRange;
      for (const p of c.probes) {
        const fx = evaluateTransitionAt(p.t_ms, trim, p.transition);
        expect(fx.sceneAlpha).toBeCloseTo(p.scene_alpha, EXACT);
        expect(fx.zoomBoost).toBeCloseTo(p.zoom_boost, EXACT);
        expect(fx.dipBlack).toBeCloseTo(p.dip_black, EXACT);
      }
    }
  });

  test("cursor click scale and idle opacity match golden fixture", () => {
    const samples = golden.cursor.samples as CursorSample[];
    for (const probe of golden.cursor.probes) {
      const c = cursorClickScaleAndOpacity(probe.t_ms, samples);
      expect(c.clickScale).toBeCloseTo(probe.expected_click_scale, EXACT);
      expect(c.opacity).toBeCloseTo(probe.expected_opacity, EXACT);
      const cam = evaluateCamera(probe.t_ms, [], samples, [], true);
      expect(cam.cursorClickScale).toBe(c.clickScale);
      expect(cam.cursorOpacity).toBe(c.opacity);
    }
  });
});

describe("studio mix timeline", () => {
  test("source time maps onto the cut-free mix clock", () => {
    const segments = editSegments({
      start_ms: 1000,
      end_ms: 9000,
      cuts: [
        [4000, 4600],
        [2000, 3000],
        [2500, 3200],
      ],
      speed: 2,
    });
    expect(segments).toEqual([
      [1000, 2000],
      [3200, 4000],
      [4600, 9000],
    ]);
    expect(sourceToMixMs(500, segments)).toBe(0);
    expect(sourceToMixMs(1500, segments)).toBe(500);
    expect(sourceToMixMs(2500, segments)).toBe(1000);
    expect(sourceToMixMs(3600, segments)).toBe(1400);
    expect(sourceToMixMs(5000, segments)).toBe(2200);
    expect(sourceToMixMs(9500, segments)).toBe(6200);
  });

  test("speed ramps split segments, time the output clock and match reaper-scene", () => {
    const ramp = golden.speed_ramps;
    const trim = ramp.trim as VideoTrimRange;
    expect(timedSegments(trim)).toEqual(ramp.timed_segments as [number, number, number][]);
    expect(outputDurationMs(trim)).toBe(ramp.output_duration_ms);
    for (const probe of ramp.probes) {
      expect(sourceToOutputMs(probe.source_ms, trim)).toBeCloseTo(probe.output_ms, EXACT);
      expect(speedAtSourceMs(probe.source_ms, trim)).toBe(probe.speed);
    }
    const flat = { ...trim, speed: 2, speed_ramps: [] };
    expect(sourceToOutputMs(6000, flat)).toBeCloseTo(
      sourceToMixMs(
        6000,
        timedSegments(flat).map(([a, b]) => [a, b]),
      ) / 2,
      EXACT,
    );
  });
});
