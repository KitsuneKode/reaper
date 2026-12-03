import { describe, expect, test } from "bun:test";
import {
  type BlockDragMode,
  clampRangeDrag,
  MIN_ZOOM_MS,
  NUDGE_FAST_MS,
  NUDGE_MS,
  nudgeRange,
} from "../src/editor/video/timeline";

const zoom = { start_ms: 2000, end_ms: 4400 };
const B = { start: 0, end: 12000 };

function drag(
  z: { start_ms: number; end_ms: number },
  mode: BlockDragMode,
  deltaMs: number,
  bounds: { start: number; end: number },
) {
  const r = clampRangeDrag(
    mode,
    z.start_ms,
    z.end_ms,
    deltaMs,
    MIN_ZOOM_MS,
    bounds.start,
    bounds.end,
    [],
    0,
  );
  return { start_ms: r.start, end_ms: r.end };
}

const key = (k: "ArrowLeft" | "ArrowRight", mods: Partial<Record<string, boolean>> = {}) => ({
  key: k,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...mods,
});

describe("zoom range drag (RangeBlock)", () => {
  test("move keeps the length and shifts both ends", () => {
    expect(drag(zoom, "move", 500, B)).toEqual({ start_ms: 2500, end_ms: 4900 });
  });

  test("move stops at the start and the end of the take", () => {
    expect(drag(zoom, "move", -9000, B)).toEqual({ start_ms: 0, end_ms: 2400 });
    expect(drag(zoom, "move", 9000, B)).toEqual({ start_ms: 9600, end_ms: 12000 });
  });

  test("resizing an edge never makes the zoom shorter than the minimum", () => {
    expect(drag(zoom, "start", 5000, B)).toEqual({
      start_ms: 4400 - MIN_ZOOM_MS,
      end_ms: 4400,
    });
    expect(drag(zoom, "end", -5000, B)).toEqual({
      start_ms: 2000,
      end_ms: 2000 + MIN_ZOOM_MS,
    });
  });

  test("resizing clamps to the take", () => {
    expect(drag(zoom, "start", -5000, B)).toEqual({ start_ms: 0, end_ms: 4400 });
    expect(drag(zoom, "end", 50000, B)).toEqual({ start_ms: 2000, end_ms: 12000 });
  });

  test("zooms stay inside the trimmed range", () => {
    const trim = { start: 1500, end: 6000 };
    expect(drag(zoom, "move", -5000, trim)).toEqual({ start_ms: 1500, end_ms: 3900 });
    expect(drag(zoom, "move", 5000, trim)).toEqual({ start_ms: 3600, end_ms: 6000 });
    expect(drag(zoom, "end", 9000, trim)).toEqual({ start_ms: 2000, end_ms: 6000 });
    expect(drag(zoom, "start", -9000, trim)).toEqual({ start_ms: 1500, end_ms: 4400 });
  });

  test("a zoom longer than a short trim is fitted inside it", () => {
    expect(drag({ start_ms: 0, end_ms: 9000 }, "move", 0, { start: 1000, end: 3000 })).toEqual({
      start_ms: 1000,
      end_ms: 3000,
    });
  });

  test("fractional deltas land on whole milliseconds", () => {
    expect(drag(zoom, "move", 10.6, B)).toEqual({ start_ms: 2011, end_ms: 4411 });
  });

  test("a drag snaps an edge to a nearby marker", () => {
    const r = clampRangeDrag("move", 2000, 4400, 480, MIN_ZOOM_MS, 0, 12000, [2500], 80);
    expect(r).toEqual({ start: 2500, end: 4900, snapMs: 2500 });
  });
});

const nudge = (k: ReturnType<typeof key>, bounds = B) =>
  nudgeRange(k, zoom.start_ms, zoom.end_ms, MIN_ZOOM_MS, bounds.start, bounds.end);

describe("zoom range keyboard nudge", () => {
  test("arrows move the whole range by 0.1 s, Shift by 1 s", () => {
    expect(nudge(key("ArrowRight"))).toEqual({ start: 2000 + NUDGE_MS, end: 4400 + NUDGE_MS });
    expect(nudge(key("ArrowLeft", { shiftKey: true }))).toEqual({
      start: 2000 - NUDGE_FAST_MS,
      end: 4400 - NUDGE_FAST_MS,
    });
  });

  test("Alt moves only the end, Ctrl or ⌘ only the start", () => {
    expect(nudge(key("ArrowRight", { altKey: true }))).toEqual({ start: 2000, end: 4500 });
    expect(nudge(key("ArrowLeft", { altKey: true, shiftKey: true }))).toEqual({
      start: 2000,
      end: 3400,
    });
    expect(nudge(key("ArrowLeft", { ctrlKey: true }))).toEqual({ start: 1900, end: 4400 });
    expect(nudge(key("ArrowRight", { metaKey: true, shiftKey: true }))).toEqual({
      start: 3000,
      end: 4400,
    });
  });

  test("nudges respect the trim and the minimum length", () => {
    const trim = { start: 1950, end: 4450 };
    expect(nudge(key("ArrowLeft", { shiftKey: true }), trim)).toEqual({ start: 1950, end: 4350 });
    expect(nudge(key("ArrowRight", { altKey: true, shiftKey: true }), trim)).toEqual({
      start: 2000,
      end: 4450,
    });
    expect(
      nudgeRange(key("ArrowRight", { ctrlKey: true }), 2000, 2400, MIN_ZOOM_MS, 0, 12000),
    ).toEqual({ start: 2000, end: 2400 });
  });

  test("other keys are left alone", () => {
    expect(nudge({ ...key("ArrowLeft"), key: "Enter" })).toBeNull();
  });
});
