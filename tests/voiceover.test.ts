import { describe, expect, test } from "bun:test";
import {
  addTake,
  levelFromSamples,
  removeTake,
  takeLabel,
  voiceOverCursor,
  overlaps,
  withTake,
} from "../src/editor/video/voiceover";

const clip = { id: "vo-1", path: "/m/a.webm", start_ms: 2000, duration_ms: 1500, gain: 1 };

describe("voice-over", () => {
  test("the cursor is the offset into the take, only while the playhead is inside it", () => {
    expect(voiceOverCursor(clip, 1999)).toBeNull();
    expect(voiceOverCursor(clip, 2000)).toBe(0);
    expect(voiceOverCursor(clip, 2750)).toBe(0.75);
    expect(voiceOverCursor(clip, 3500)).toBeNull();
  });

  test("takes stay ordered by start and start at full gain", () => {
    const one = addTake(undefined, {
      id: "b",
      path: "/m/b.webm",
      start_ms: 5000,
      duration_ms: 900,
    });
    const two = addTake(one, { id: "a", path: "/m/a.webm", start_ms: 1000, duration_ms: 900 });
    expect(two.map((c) => c.id)).toEqual(["a", "b"]);
    expect(two.every((c) => c.gain === 1)).toBe(true);
    expect(removeTake(two, "a").map((c) => c.id)).toEqual(["b"]);
    expect(removeTake(undefined, "a")).toEqual([]);
  });

  test("the level meter is 0 for silence and saturates at 1", () => {
    expect(levelFromSamples(new Float32Array(64))).toBe(0);
    expect(levelFromSamples(new Float32Array(64).fill(1))).toBe(1);
    expect(levelFromSamples(new Float32Array(0))).toBe(0);
  });

  test("take lengths read naturally", () => {
    expect(takeLabel(1500)).toBe("1.5s");
    expect(takeLabel(65_000)).toBe("1:05");
  });
});

describe("retakes", () => {
  const first = { id: "a", path: "/m/a.webm", start_ms: 1000, duration_ms: 2000, gain: 1 };
  const later = { id: "b", path: "/m/b.webm", start_ms: 8000, duration_ms: 1000, gain: 1 };

  test("a take that overlaps an earlier one replaces it", () => {
    const r = withTake([first, later], {
      id: "c",
      path: "/m/c.webm",
      start_ms: 2500,
      duration_ms: 1000,
    });
    expect(r.clips.map((c) => c.id)).toEqual(["c", "b"]);
    expect(r.replaced).toBe(1);
  });

  test("touching ends are not an overlap", () => {
    expect(overlaps(first, { start_ms: 3000, duration_ms: 500 })).toBe(false);
    const r = withTake([first], { id: "c", path: "/m/c.webm", start_ms: 3000, duration_ms: 500 });
    expect(r.replaced).toBe(0);
    expect(r.clips.map((c) => c.id)).toEqual(["a", "c"]);
  });

  test("the first take on an empty project replaces nothing", () => {
    expect(
      withTake(undefined, { id: "c", path: "/m/c.webm", start_ms: 0, duration_ms: 500 }).replaced,
    ).toBe(0);
  });
});
