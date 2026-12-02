import { describe, expect, test } from "bun:test";
import {
  BROWSER_BAR_RATIO,
  browserBarHeight,
  outputGeometry,
  resolveCanvasSize,
} from "../src/editor/composite";
import type { FrameStyle } from "../src/lib/types";

const frame = (over: Partial<FrameStyle> = {}): FrameStyle => ({
  padding: 0,
  radius: 12,
  shadow: 0,
  inset: 0,
  aspect: "auto",
  browser_bar: false,
  ...over,
});

describe("resolveCanvasSize", () => {
  test("standard aspects map to share-ready canvases", () => {
    expect(resolveCanvasSize("16:9", 2560, 1600)).toEqual({ width: 1920, height: 1080 });
    expect(resolveCanvasSize("1:1", 2560, 1600)).toEqual({ width: 1080, height: 1080 });
    expect(resolveCanvasSize("4:5", 2560, 1600)).toEqual({ width: 1080, height: 1350 });
    expect(resolveCanvasSize("9:16", 2560, 1600)).toEqual({ width: 1080, height: 1920 });
  });

  test("auto follows the source with even sides", () => {
    expect(resolveCanvasSize("auto", 2560, 1600)).toEqual({ width: 2560, height: 1600 });
    expect(resolveCanvasSize("auto", 1367, 769)).toEqual({ width: 1366, height: 768 });
  });

  test("unknown or missing aspects fall back to auto", () => {
    expect(resolveCanvasSize("4:3", 1440, 900)).toEqual({ width: 1440, height: 900 });
    expect(resolveCanvasSize(undefined, 1440, 900)).toEqual({ width: 1440, height: 900 });
    expect(resolveCanvasSize("constructor", 1440, 900)).toEqual({ width: 1440, height: 900 });
  });
});

describe("outputGeometry", () => {
  test("auto keeps the source frame and wraps it in padding", () => {
    const g = outputGeometry({ width: 1920, height: 1080, frame: frame({ padding: 64 }) });
    expect(g).toEqual({
      outW: 2048,
      outH: 1208,
      pad: 64,
      frameX: 64,
      frameY: 64,
      frameW: 1920,
      frameH: 1080,
      barH: 0,
    });
  });

  test("auto with a browser bar grows the canvas by the bar", () => {
    const g = outputGeometry({
      width: 1920,
      height: 1080,
      frame: frame({ padding: 64, browser_bar: true }),
    });
    expect(g.barH).toBe(browserBarHeight(1920));
    expect(g.outH).toBe(1080 + 128 + g.barH);
    expect(g.frameY).toBe(64 + g.barH);
  });

  for (const aspect of ["16:9", "1:1", "4:5", "9:16"] as const) {
    for (const browser_bar of [false, true]) {
      test(`${aspect}${browser_bar ? " + bar" : ""} fits the padded frame inside the canvas`, () => {
        const pad = 80;
        const g = outputGeometry({
          width: 2560,
          height: 1440,
          frame: frame({ padding: pad, aspect, browser_bar }),
        });
        const canvas = resolveCanvasSize(aspect, 2560, 1440);
        expect(g.outW).toBe(canvas.width);
        expect(g.outH).toBe(canvas.height);
        expect(g.frameW % 2).toBe(0);
        expect(g.frameH % 2).toBe(0);
        expect(g.frameW / g.frameH).toBeCloseTo(2560 / 1440, 2);
        expect(g.frameX).toBeGreaterThanOrEqual(pad);
        expect(g.frameX + g.frameW).toBeLessThanOrEqual(g.outW - pad);
        expect(g.frameY - g.barH).toBeGreaterThanOrEqual(pad - 1);
        expect(g.frameY + g.frameH).toBeLessThanOrEqual(g.outH - pad + 1);
        const slackX = g.outW - 2 * pad - g.frameW;
        const slackY = g.outH - 2 * pad - g.frameH - g.barH;
        expect(Math.min(slackX, slackY)).toBeLessThanOrEqual(2);
        expect(Math.abs(g.frameX - (g.outW - g.frameW - g.frameX))).toBeLessThanOrEqual(1);
        expect(g.barH).toBe(browser_bar ? Math.round(g.frameW * BROWSER_BAR_RATIO) : 0);
      });
    }
  }
});
