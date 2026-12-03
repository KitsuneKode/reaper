import { describe, expect, test } from "bun:test";
import { dragZoomRange, MIN_ZOOM_MS } from "../src/editor/video/timeline";

const zoom = { start_ms: 2000, end_ms: 4400 };
const B = { start: 0, end: 12000 };

describe("dragZoomRange", () => {
  test("move keeps the length and shifts both ends", () => {
    expect(dragZoomRange(zoom, "move", 500, B)).toEqual({ start_ms: 2500, end_ms: 4900 });
  });

  test("move stops at the start and the end of the take", () => {
    expect(dragZoomRange(zoom, "move", -9000, B)).toEqual({ start_ms: 0, end_ms: 2400 });
    expect(dragZoomRange(zoom, "move", 9000, B)).toEqual({ start_ms: 9600, end_ms: 12000 });
  });

  test("resizing an edge never makes the zoom shorter than the minimum", () => {
    expect(dragZoomRange(zoom, "start", 5000, B)).toEqual({
      start_ms: 4400 - MIN_ZOOM_MS,
      end_ms: 4400,
    });
    expect(dragZoomRange(zoom, "end", -5000, B)).toEqual({
      start_ms: 2000,
      end_ms: 2000 + MIN_ZOOM_MS,
    });
  });

  test("resizing clamps to the take", () => {
    expect(dragZoomRange(zoom, "start", -5000, B)).toEqual({ start_ms: 0, end_ms: 4400 });
    expect(dragZoomRange(zoom, "end", 50000, B)).toEqual({ start_ms: 2000, end_ms: 12000 });
  });

  test("zooms stay inside the trimmed range", () => {
    const trim = { start: 1500, end: 6000 };
    expect(dragZoomRange(zoom, "move", -5000, trim)).toEqual({ start_ms: 1500, end_ms: 3900 });
    expect(dragZoomRange(zoom, "move", 5000, trim)).toEqual({ start_ms: 3600, end_ms: 6000 });
    expect(dragZoomRange(zoom, "end", 9000, trim)).toEqual({ start_ms: 2000, end_ms: 6000 });
  });

  test("a zoom longer than a short trim is fitted inside it", () => {
    expect(
      dragZoomRange({ start_ms: 0, end_ms: 9000 }, "move", 0, { start: 1000, end: 3000 }),
    ).toEqual({
      start_ms: 1000,
      end_ms: 3000,
    });
  });

  test("fractional deltas land on whole milliseconds", () => {
    expect(dragZoomRange(zoom, "move", 10.6, B)).toEqual({ start_ms: 2011, end_ms: 4411 });
  });
});
