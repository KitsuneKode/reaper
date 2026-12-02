import { describe, expect, test } from "bun:test";
import { dragZoomRange, MIN_ZOOM_MS } from "../src/editor/video/timeline";

const zoom = { start_ms: 2000, end_ms: 4400 };

describe("dragZoomRange", () => {
  test("move keeps the length and shifts both ends", () => {
    expect(dragZoomRange(zoom, "move", 500, 12000)).toEqual({ start_ms: 2500, end_ms: 4900 });
  });

  test("move stops at the start and the end of the take", () => {
    expect(dragZoomRange(zoom, "move", -9000, 12000)).toEqual({ start_ms: 0, end_ms: 2400 });
    expect(dragZoomRange(zoom, "move", 9000, 12000)).toEqual({ start_ms: 9600, end_ms: 12000 });
  });

  test("resizing an edge never makes the zoom shorter than the minimum", () => {
    expect(dragZoomRange(zoom, "start", 5000, 12000)).toEqual({
      start_ms: 4400 - MIN_ZOOM_MS,
      end_ms: 4400,
    });
    expect(dragZoomRange(zoom, "end", -5000, 12000)).toEqual({
      start_ms: 2000,
      end_ms: 2000 + MIN_ZOOM_MS,
    });
  });

  test("resizing clamps to the take", () => {
    expect(dragZoomRange(zoom, "start", -5000, 12000)).toEqual({ start_ms: 0, end_ms: 4400 });
    expect(dragZoomRange(zoom, "end", 50000, 12000)).toEqual({ start_ms: 2000, end_ms: 12000 });
  });

  test("fractional deltas land on whole milliseconds", () => {
    expect(dragZoomRange(zoom, "move", 10.6, 12000)).toEqual({ start_ms: 2011, end_ms: 4411 });
  });
});
