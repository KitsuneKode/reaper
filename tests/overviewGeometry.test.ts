import { describe, expect, test } from "bun:test";
import {
  buildOverviewWavePath,
  computeViewportWindow,
  scrollLeftFromOverviewClick,
} from "../src/editor/video/overviewGeometry";

describe("computeViewportWindow", () => {
  test("returns full width when content fits inside viewport", () => {
    expect(computeViewportWindow(0, 800, 800)).toEqual({ leftPct: 0, widthPct: 100 });
    expect(computeViewportWindow(120, 900, 600)).toEqual({ leftPct: 0, widthPct: 100 });
  });

  test("handles zero, negative, or non-finite dimensions safely", () => {
    expect(computeViewportWindow(0, 0, 1000)).toEqual({ leftPct: 0, widthPct: 100 });
    expect(computeViewportWindow(0, 500, 0)).toEqual({ leftPct: 0, widthPct: 100 });
    expect(computeViewportWindow(Number.NaN, 500, 1000)).toEqual({ leftPct: 0, widthPct: 50 });
  });

  test("computes accurate percentages and clamps scroll bounds", () => {
    expect(computeViewportWindow(0, 250, 1000)).toEqual({ leftPct: 0, widthPct: 25 });
    expect(computeViewportWindow(250, 250, 1000)).toEqual({ leftPct: 25, widthPct: 25 });
    expect(computeViewportWindow(750, 250, 1000)).toEqual({ leftPct: 75, widthPct: 25 });
    expect(computeViewportWindow(-100, 250, 1000)).toEqual({ leftPct: 0, widthPct: 25 });
    expect(computeViewportWindow(9999, 250, 1000)).toEqual({ leftPct: 75, widthPct: 25 });
  });
});

describe("scrollLeftFromOverviewClick", () => {
  test("centers viewport around click ratio", () => {
    expect(scrollLeftFromOverviewClick(0.5, 200, 1000)).toBe(400);
    expect(scrollLeftFromOverviewClick(0.3, 200, 1000)).toBe(200);
  });

  test("clamps cleanly to [0, maxScroll]", () => {
    expect(scrollLeftFromOverviewClick(0, 200, 1000)).toBe(0);
    expect(scrollLeftFromOverviewClick(0.05, 200, 1000)).toBe(0);
    expect(scrollLeftFromOverviewClick(0.95, 200, 1000)).toBe(800);
    expect(scrollLeftFromOverviewClick(1.5, 200, 1000)).toBe(800);
    expect(scrollLeftFromOverviewClick(-0.2, 200, 1000)).toBe(0);
  });

  test("returns 0 when unzoomed or invalid", () => {
    expect(scrollLeftFromOverviewClick(0.5, 800, 800)).toBe(0);
    expect(scrollLeftFromOverviewClick(0.5, 900, 600)).toBe(0);
    expect(scrollLeftFromOverviewClick(Number.NaN, 200, 1000)).toBe(0);
  });
});

describe("overview waveform", () => {
  test("buildOverviewWavePath downsamples peaks into SVG path", () => {
    expect(buildOverviewWavePath(null)).toBeNull();
    expect(buildOverviewWavePath([])).toBeNull();
    const path = buildOverviewWavePath([0.2, 0.8, 0.5, 1], 16, 160, 20);
    expect(path).not.toBeNull();
    expect(path?.match(/M/g)?.length).toBe(16);
  });
});
