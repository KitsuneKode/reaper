import { describe, expect, test } from "bun:test";
import {
  BROWSER_BAR_RATIO,
  browserBarHeight,
  browserChromeFor,
  frameTiltAt,
  outputGeometry,
  resolveCanvasSize,
  staticLayerKey,
  untiltPoint,
} from "../src/editor/composite";
import { exportOutHeight } from "../src/lib/format";
import type { BackdropConfig, FrameStyle } from "../src/lib/types";

const layoutInput = (width: number, height: number, aspect: string, format: string | null = null) =>
  ({
    width,
    height,
    padding: 0,
    aspect,
    browserBar: false,
    reframe: "fit",
    stackedCamera: false,
    format,
  }) as const;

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
  test("standard aspects use their base canvas (exports scale it, see exportOutHeight)", () => {
    expect(resolveCanvasSize("16:9", 1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(resolveCanvasSize("1:1", 1920, 1080)).toEqual({ width: 1080, height: 1080 });
    expect(resolveCanvasSize("4:5", 1920, 1080)).toEqual({ width: 1080, height: 1350 });
    expect(resolveCanvasSize("9:16", 1920, 1080)).toEqual({ width: 1080, height: 1920 });
    expect(resolveCanvasSize("21:9", 1920, 1080)).toEqual({ width: 2560, height: 1080 });
    expect(resolveCanvasSize("4:3", 1920, 1080)).toEqual({ width: 1440, height: 1080 });
    expect(resolveCanvasSize("16:9", 2560, 1440)).toEqual({ width: 1920, height: 1080 });
  });

  test("a fixed aspect without a format exports at the recording's resolution class", () => {
    expect(exportOutHeight(layoutInput(2560, 1440, "16:9"), undefined, undefined)).toBe(1440);
    expect(exportOutHeight(layoutInput(2560, 1440, "9:16"), undefined, undefined)).toBe(2560);
    expect(exportOutHeight(layoutInput(3840, 2160, "21:9"), undefined, undefined)).toBe(2160);
    expect(exportOutHeight(layoutInput(1920, 1080, "16:9"), undefined, undefined)).toBeNull();
    expect(exportOutHeight(layoutInput(2560, 1440, "16:9"), undefined, 1080)).toBeNull();
    expect(
      exportOutHeight(layoutInput(2560, 1440, "16:9", "youtube-1080"), undefined, 1080),
    ).toBeNull();
    expect(exportOutHeight(layoutInput(2560, 1440, "16:9", "youtube-4k"), 2160, 2160)).toBe(2160);
    expect(exportOutHeight(layoutInput(2560, 1440, "auto"), undefined, 1080)).toBe(1080);
  });

  test("auto follows the source with even sides", () => {
    expect(resolveCanvasSize("auto", 2560, 1600)).toEqual({ width: 2560, height: 1600 });
    expect(resolveCanvasSize("auto", 1367, 769)).toEqual({ width: 1366, height: 768 });
  });

  test("unknown or missing aspects fall back to auto", () => {
    expect(resolveCanvasSize("3:2", 1440, 900)).toEqual({ width: 1440, height: 900 });
    expect(resolveCanvasSize(undefined, 1440, 900)).toEqual({ width: 1440, height: 900 });
    expect(resolveCanvasSize("constructor", 1440, 900)).toEqual({ width: 1440, height: 900 });
  });
});

describe("outputGeometry", () => {
  test("auto keeps the source frame and wraps it in padding", () => {
    const g = outputGeometry({ width: 1920, height: 1080, frame: frame({ padding: 64 }) });
    expect(g).toMatchObject({
      outW: 2048,
      outH: 1208,
      pad: 64,
      frameX: 64,
      frameY: 64,
      frameW: 1920,
      frameH: 1080,
      barH: 0,
      view: [1, 1],
      camera: null,
      safeActive: false,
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

const backdrop = (over: Partial<BackdropConfig> = {}): BackdropConfig => ({
  kind: "gradient",
  preset_id: "test",
  color_a: "#1A1A2E",
  color_b: "#16213E",
  color_c: "#0F3460",
  angle: 135,
  halftone: false,
  ...over,
});

describe("browserChromeFor", () => {
  test("matches the export renderer: light chrome only on a light lead colour", () => {
    expect(browserChromeFor(backdrop({ color_a: "#F5F5F7" })).light).toBe(true);
    expect(browserChromeFor(backdrop({ color_a: "#1A1A2E" })).light).toBe(false);
    expect(browserChromeFor(backdrop({ color_a: "#A0A0A0" })).light).toBe(false);
    expect(browserChromeFor(backdrop({ color_a: "#B0B0B0" })).light).toBe(true);
  });

  test("an unreadable colour falls back to dark chrome", () => {
    expect(browserChromeFor(backdrop({ color_a: "tomato" })).light).toBe(false);
    expect(browserChromeFor(backdrop({ color_a: "#FFF" })).light).toBe(false);
  });
});

describe("staticLayerKey", () => {
  const project = { width: 1920, height: 1080, frame: frame(), backdrop: backdrop() };

  test("is stable for the same output and look", () => {
    expect(staticLayerKey(project, 960, 540)).toBe(staticLayerKey({ ...project }, 960, 540));
  });

  test("changes with the pixel size, backdrop and every frame setting it paints", () => {
    const key = staticLayerKey(project, 960, 540);
    const variants = [
      staticLayerKey(project, 1920, 1080),
      staticLayerKey({ ...project, backdrop: backdrop({ color_b: "#000000" }) }, 960, 540),
      staticLayerKey({ ...project, backdrop: backdrop({ angle: 90 }) }, 960, 540),
      staticLayerKey({ ...project, backdrop: backdrop({ halftone: true }) }, 960, 540),
      staticLayerKey({ ...project, backdrop: backdrop({ kind: "solid" }) }, 960, 540),
      staticLayerKey({ ...project, frame: frame({ padding: 40 }) }, 960, 540),
      staticLayerKey({ ...project, frame: frame({ radius: 4 }) }, 960, 540),
      staticLayerKey({ ...project, frame: frame({ shadow: 0.5 }) }, 960, 540),
      staticLayerKey({ ...project, frame: frame({ browser_bar: true }) }, 960, 540),
      staticLayerKey({ ...project, frame: frame({ aspect: "1:1" }) }, 960, 540),
      staticLayerKey({ ...project, format: "reels" }, 960, 540),
    ];
    for (const v of variants) expect(v).not.toBe(key);
  });

  test("changes when the frame moves though no frame setting did", () => {
    const vertical = { ...project, frame: frame({ aspect: "9:16", padding: 40 }) };
    const geo = outputGeometry(vertical);
    const moved = { ...geo, frameY: geo.frameY + 24, frameH: geo.frameH - 24 };
    const taller = { ...geo, outH: geo.outH + 2 };
    const barred = { ...geo, barH: geo.barH + 30 };
    const key = staticLayerKey(vertical, 540, 960, geo);
    expect(staticLayerKey(vertical, 540, 960)).toBe(key);
    for (const g of [moved, taller, barred]) {
      expect(staticLayerKey(vertical, 540, 960, g)).not.toBe(key);
    }
  });
});

describe("3D tilt preview hit-testing", () => {
  const project = { width: 1920, height: 1080, frame: frame({ padding: 40, tilt: 0.8 }) };
  const geo = outputGeometry(project);

  test("no tilt keeps pointer maths flat", () => {
    expect(frameTiltAt({ frame: frame() }, geo, { scale: 1, centerX: 0.5, centerY: 0.5 })).toBe(
      null,
    );
    expect(untiltPoint(null, 12, 34)).toEqual({ x: 12, y: 34 });
  });

  test("a click on the tilted frame maps back to the flat frame point it shows", () => {
    for (const cam of [
      { scale: 1, centerX: 0.5, centerY: 0.5 },
      { scale: 2.2, centerX: 0.9, centerY: 0.1 },
    ]) {
      const t = frameTiltAt(project, geo, cam);
      expect(t).not.toBe(null);
      if (!t) continue;
      for (const [x, y] of [
        [geo.frameX, geo.frameY],
        [geo.frameX + geo.frameW, geo.frameY + geo.frameH],
        [geo.frameX + geo.frameW * 0.3, geo.frameY + geo.frameH * 0.8],
      ] as const) {
        const dx = x - t.cx;
        const dy = y - t.cy;
        const shown = { x: t.cx + t.a * dx + t.c * dy, y: t.cy + t.b * dx + t.d * dy };
        const back = untiltPoint(t, shown.x, shown.y);
        expect(back.x).toBeCloseTo(x, 6);
        expect(back.y).toBeCloseTo(y, 6);
      }
    }
  });
});
