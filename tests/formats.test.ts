import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { outputGeometry } from "../src/editor/composite";
import { FORMAT_PRESETS, formatById } from "../src/editor/video/constants";
import { zoomFocusAt } from "../src/editor/video/projectEdits";
import { exportSizeLabel, followCrops, safeZones } from "../src/editor/video/formatInfo";
import {
  exportLayout,
  intersects,
  type LayoutInput,
  liftClearOf,
  markRect,
  placeInSafe,
  type Rect,
  safeInsets,
  safeRect,
  WATERMARK_SIZE,
  watermarkRect,
} from "../src/lib/format";
import { buildReframeTrack, reframeAt, viewRectAt } from "../src/lib/reframe";
import { anchoredBubbleRect } from "../src/lib/spring";
import type { CursorSample, FrameStyle, VideoProject, ZoomKeyframe } from "../src/lib/types";
import {
  effectiveWatermark,
  forgetWatermarkPreference,
  setWatermarkPreference,
  subscribeWatermarkPreference,
  WATERMARK_PREF_KEY,
  watermarkPreference,
} from "../src/lib/watermark";
import golden from "./fixtures/format-golden.json";

const EXACT = 6;
type Quad = [number, number, number, number];
const quad = (r: Rect): Quad => [r.x, r.y, r.w, r.h];
const inside = (r: Rect, outer: Rect) =>
  r.x >= outer.x - 1e-9 &&
  r.y >= outer.y - 1e-9 &&
  r.x + r.w <= outer.x + outer.w + 1e-9 &&
  r.y + r.h <= outer.y + outer.h + 1e-9;

function expectQuad(actual: Quad, expected: number[]) {
  expect(actual).toHaveLength(4);
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], EXACT));
}

describe("layout golden (shared with reaper-core)", () => {
  for (const c of golden.layouts) {
    const name = `${c.format ?? c.aspect} ${c.width}×${c.height} pad ${c.padding} ${c.reframe}${c.stacked ? " stacked" : ""}${c.browser_bar ? " bar" : ""} → ${c.out_height ?? "base"}`;
    test(name, () => {
      const input: LayoutInput = {
        width: c.width,
        height: c.height,
        padding: c.padding,
        aspect: c.aspect,
        browserBar: c.browser_bar,
        reframe: c.reframe === "follow" ? "follow" : "fit",
        stackedCamera: c.stacked,
        format: c.format,
      };
      const l = exportLayout(input, c.out_height);
      expect([l.outW, l.outH]).toEqual(c.expect.out);
      expectQuad(quad(l.frame), c.expect.frame);
      expect(l.barH).toBeCloseTo(c.expect.bar_h, EXACT);
      expect(l.view[0]).toBeCloseTo(c.expect.view[0], EXACT);
      expect(l.view[1]).toBeCloseTo(c.expect.view[1], EXACT);
      expectQuad(quad(l.safe), c.expect.safe);
      if (c.expect.camera === null) expect(l.camera).toBeNull();
      else expectQuad(quad(l.camera as Rect), c.expect.camera);
      expectQuad(quad(watermarkRect(l.outW, l.outH, l.safe)), c.expect.watermark);
      const camera = {
        enabled: true,
        layout: c.stacked ? ("stack" as const) : ("bubble" as const),
        x: 0.88,
        y: 0.8,
        size: 0.2,
      };
      expectQuad(quad(markRect(l.outW, l.outH, l.safe, camera)), c.expect.mark_beside_camera);
    });
  }
});

describe("reframe golden (shared with reaper-scene)", () => {
  for (const [i, c] of golden.reframe.entries()) {
    test(`case ${i}`, () => {
      const track = buildReframeTrack(
        c.start_ms,
        c.end_ms,
        c.zooms as ZoomKeyframe[],
        c.samples as CursorSample[],
        c.view as [number, number],
      );
      for (const p of c.probes) {
        const [x, y] = reframeAt(track, p.t_ms);
        expect(x).toBeCloseTo(p.x, 9);
        expect(y).toBeCloseTo(p.y, 9);
      }
    });
  }
});

const input = (aspect: string, format: string, reframe: "fit" | "follow"): LayoutInput => ({
  width: 1920,
  height: 1080,
  padding: aspect === "9:16" ? 0 : 48,
  aspect,
  browserBar: false,
  reframe,
  stackedCamera: false,
  format,
});

describe("formats", () => {
  test("every fixed-aspect preset exports at its exact size", () => {
    for (const f of FORMAT_PRESETS.filter((p) => p.aspect !== "auto")) {
      const l = exportLayout(input(f.aspect, f.id, f.reframe), f.height);
      expect([l.outW, l.outH]).toEqual([f.width, f.height]);
    }
  });

  test("vertical follow fills the canvas with a 9:16 slice of the recording", () => {
    const l = exportLayout(input("9:16", "reels", "follow"), 1920);
    expect(quad(l.frame)).toEqual([0, 0, 1080, 1920]);
    expect(l.view[0]).toBeCloseTo((1080 * 1080) / 1920 / 1920, 9);
    expect(l.view[1]).toBe(1);
  });

  test("the follow crop stays inside the recording and moves smoothly", () => {
    const samples: CursorSample[] = Array.from({ length: 41 }, (_, i) => ({
      t_ms: i * 100,
      x: i < 20 ? 0.02 : 0.98,
      y: 0.5,
      clicked: false,
      shape: null,
    }));
    const view: [number, number] = [0.3164, 1];
    const track = buildReframeTrack(0, 4000, [], samples, view);
    let prev = viewRectAt(track, 0, view);
    for (let t = 20; t <= 4000; t += 20) {
      const r = viewRectAt(track, t, view);
      expect(r[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(r[0] + r[2]).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(r[0] - prev[0])).toBeLessThan(0.08);
      prev = r;
    }
    expect(viewRectAt(track, 4000, view)[0]).toBeGreaterThan(0.6);
  });

  test("an aim click in follow mode lands on the source under the pointer", () => {
    const geo = { frameX: 0, frameY: 0, frameW: 1080, frameH: 1920 };
    const view: Quad = [0.5, 0, 0.25, 1];
    const g = geo as Parameters<typeof zoomFocusAt>[2];
    expect(zoomFocusAt(540, 960, g, view)).toEqual({ target_x: 0.625, target_y: 0.5 });
    expect(zoomFocusAt(540, 960, g)).toEqual({ target_x: 0.5, target_y: 0.5 });
  });
});

const labelProject = (aspect: string, padding: number) =>
  ({
    width: 1920,
    height: 1080,
    fps: 60,
    frame: { aspect, padding, radius: 0, shadow: 0, inset: 0 },
  }) as unknown as VideoProject;

describe("format labels", () => {
  test("the export size label is the exact output size and capped frame rate", () => {
    expect(exportSizeLabel(labelProject("9:16", 0), "share", formatById("reels"))).toBe(
      "1080×1920 · 30 fps",
    );
    expect(exportSizeLabel(labelProject("16:9", 48), "share", formatById("youtube-4k"))).toBe(
      "3840×2160 · 60 fps",
    );
  });

  test("Framing only shows when following would crop", () => {
    expect(followCrops(labelProject("9:16", 0))).toBe(true);
    expect(followCrops(labelProject("16:9", 0))).toBe(false);
    expect(followCrops(labelProject("auto", 48))).toBe(false);
  });
});

describe("safe areas", () => {
  const verticals = FORMAT_PRESETS.filter((f) => f.aspect === "9:16");

  test("only vertical platforms reserve chrome", () => {
    for (const f of FORMAT_PRESETS) {
      expect(safeInsets(f.id) !== null).toBe(f.aspect === "9:16");
    }
  });

  test("the safe rect sits inside the canvas, clear of the bottom caption shelf", () => {
    for (const f of verticals) {
      const s = safeRect(f.width, f.height, f.id);
      expect(inside(s, { x: 0, y: 0, w: f.width, h: f.height })).toBe(true);
      expect(s.y + s.h).toBeLessThanOrEqual(f.height * 0.8 + 1);
      expect(s.x + s.w).toBeLessThanOrEqual(f.width * 0.88 + 1);
    }
  });

  test("the overlay draws the zones the safe rect leaves out", () => {
    const frame = { aspect: "9:16", padding: 0, reframe: "follow" } as FrameStyle;
    const geo = outputGeometry({ width: 1920, height: 1080, frame, format: "reels" });
    const s = geo.safe;
    const zones = safeZones(geo, "reels");
    expect(zones.map((z) => z.key)).toEqual(["top", "bottom", "rail"]);
    expect(zones[0].height).toBe(s.y);
    expect(zones[1].top).toBe(s.y + s.h);
    expect(zones[2].left).toBe(s.x + s.w);
    expect(safeZones(geo, null)).toEqual([]);
  });

  test("HUD and captions are pulled inside the safe rect", () => {
    const safe = safeRect(1080, 1920, "tiktok");
    const p = placeInSafe(1000, 1800, 300, 80, safe, 0, 1);
    expect(inside({ ...p, w: 300, h: 80 }, safe)).toBe(true);
    expect(placeInSafe(1000, 1800, 300, 80, null, 0, 1)).toEqual({ x: 1000, y: 1800 });
  });

  test("top captions are pushed below the platform's top bar", () => {
    const safe = safeRect(1080, 1920, "reels");
    const p = placeInSafe(390, 64, 300, 80, safe, 0, 2);
    expect(p.y).toBe(safe.y + 24);
    expect(inside({ ...p, w: 300, h: 80 }, safe)).toBe(true);
  });

  test("the webcam bubble default stays inside the safe rect on every vertical", () => {
    for (const f of verticals) {
      const safe = safeRect(f.width, f.height, f.id);
      const wc = { ...f.webcam, enabled: true } as Parameters<typeof anchoredBubbleRect>[2];
      const r = anchoredBubbleRect(f.width, f.height, wc, 1, 8, safe);
      expect(inside({ x: r.x, y: r.y, w: r.size, h: r.size }, safe)).toBe(true);
    }
  });
});

describe("watermark placement", () => {
  test("bottom-right inside the safe rect, scaled to the output, true to the artwork", () => {
    for (const f of FORMAT_PRESETS) {
      const safe = safeRect(f.width, f.height, f.id);
      const m = watermarkRect(f.width, f.height, safe);
      expect(inside(m, safe)).toBe(true);
      const unit = Math.min(f.width, f.height);
      expect(m.h).toBe(Math.round(unit * 0.06));
      expect(m.w / m.h).toBeCloseTo(WATERMARK_SIZE.width / WATERMARK_SIZE.height, 1);
      expect(safe.x + safe.w - (m.x + m.w)).toBe(Math.round(unit * 0.022));
    }
  });

  test("it scales with the export, not the preview", () => {
    const a = watermarkRect(1920, 1080, safeRect(1920, 1080, null));
    const b = watermarkRect(3840, 2160, safeRect(3840, 2160, null));
    expect(b.h).toBe(a.h * 2);
  });

  test("captions that would cover it lift above it", () => {
    const mark = watermarkRect(1080, 1920, safeRect(1080, 1920, "reels"));
    const caption: Rect = { x: 100, y: mark.y + 10, w: 880, h: 90 };
    const lifted = liftClearOf(caption, mark, 12);
    expect(intersects(lifted, mark)).toBe(false);
    expect(lifted.y + lifted.h).toBe(mark.y - 12);
    const clear: Rect = { ...caption, y: 200 };
    expect(liftClearOf(clear, mark, 12)).toBe(clear);
    expect(liftClearOf(caption, null, 12)).toBe(caption);
  });
});

describe("watermark preference", () => {
  const store = new Map<string, string>();
  const g = globalThis as { window?: unknown };
  const hadWindow = "window" in g;
  const prior = g.window;
  g.window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  };
  afterAll(() => {
    forgetWatermarkPreference();
    if (hadWindow) g.window = prior;
    else delete g.window;
  });
  beforeEach(() => {
    store.clear();
    forgetWatermarkPreference();
  });

  test("on by default", () => {
    expect(watermarkPreference()).toBe(true);
    expect(effectiveWatermark({})).toBe(true);
  });

  test("turning it off persists for the user and notifies the menu", () => {
    let calls = 0;
    const stop = subscribeWatermarkPreference(() => calls++);
    setWatermarkPreference(false);
    stop();
    setWatermarkPreference(false);
    expect(calls).toBe(1);
    expect(store.get(WATERMARK_PREF_KEY)).toBe("false");
    forgetWatermarkPreference();
    expect(watermarkPreference()).toBe(false);
    expect(effectiveWatermark({})).toBe(false);
  });

  test("a project's own choice wins over the preference", () => {
    setWatermarkPreference(false);
    expect(effectiveWatermark({ watermark: true })).toBe(true);
    setWatermarkPreference(true);
    expect(effectiveWatermark({ watermark: false })).toBe(false);
  });

  test("a corrupt stored value falls back to on", () => {
    store.set(WATERMARK_PREF_KEY, '"maybe"');
    expect(watermarkPreference()).toBe(true);
  });
});
