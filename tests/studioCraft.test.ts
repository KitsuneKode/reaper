import { describe, expect, test } from "bun:test";
import {
  activeFormat,
  durationNote,
  estimateShareBytes,
  exportOptionsFor,
  FORMAT_PRESETS,
  formatById,
  frameFor,
  FIT_PADDING,
  GITHUB_MAX_BYTES,
  isOverDuration,
  MBPS,
  SHARE_MAX_HEIGHT,
  TL_ZOOM_MAX,
} from "../src/editor/video/constants";
import {
  clampTimelineZoom,
  frameMs,
  frameStepTarget,
  nextShuttle,
  reverseTarget,
  steppedTimelineZoom,
  wheelZoomAnchor,
} from "../src/editor/video/timeline";
import { isPaletteShortcut, isSearchShortcut } from "../src/lib/shortcuts";

const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("frame stepping and shuttle", () => {
  test("a frame is 1000 / fps, with a sane fallback", () => {
    expect(frameMs(60)).toBeCloseTo(16.667, 2);
    expect(frameMs(30)).toBeCloseTo(33.333, 2);
    expect(frameMs(0)).toBe(1000);
    expect(frameMs(Number.NaN)).toBeCloseTo(16.667, 2);
  });

  test("steps snap to the frame grid", () => {
    expect(frameStepTarget(1000, 1, 60)).toBeCloseTo((60 + 1) * (1000 / 60), 5);
    expect(frameStepTarget(1003, -1, 60)).toBeCloseTo(59 * (1000 / 60), 5);
    expect(frameStepTarget(0, -1, 30)).toBeCloseTo(-1000 / 30, 5);
  });

  test("reverse playback jumps over a cut instead of sticking at its end", () => {
    const cuts: [number, number][] = [[2000, 3000]];
    expect(reverseTarget(2500, cuts)).toBe(1999);
    expect(reverseTarget(2000, cuts)).toBe(1999);
    expect(reverseTarget(3000, cuts)).toBe(3000);
    expect(reverseTarget(1500, cuts)).toBe(1500);
  });

  test("repeated J or L doubles up to the cap, a direction change resets", () => {
    let s = nextShuttle({ dir: 0, rate: 1 }, 1, 4);
    expect(s).toEqual({ dir: 1, rate: 1 });
    s = nextShuttle(s, 1, 4);
    expect(s.rate).toBe(2);
    s = nextShuttle(nextShuttle(s, 1, 4), 1, 4);
    expect(s.rate).toBe(4);
    expect(nextShuttle(s, -1, 4)).toEqual({ dir: -1, rate: 1 });
  });
});

describe("timeline zoom", () => {
  test("zoom is clamped to 1×–8× in quarter steps", () => {
    expect(TL_ZOOM_MAX).toBe(8);
    expect(clampTimelineZoom(12)).toBe(8);
    expect(clampTimelineZoom(0.5)).toBe(1);
  });

  test("buttons step multiplicatively and stop at the ends", () => {
    let z = 1;
    const seen = [z];
    for (let i = 0; i < 8; i++) {
      z = steppedTimelineZoom(z, 1);
      seen.push(z);
    }
    expect(seen.at(-1)).toBe(8);
    expect(seen.every((v, i) => i === 0 || v >= (seen[i - 1] ?? 0))).toBe(true);
    expect(steppedTimelineZoom(1, -1)).toBe(1);
  });

  test("wheel zoom anchors on the pointer", () => {
    const a = wheelZoomAnchor(250, { left: 50, width: 400 }, 100);
    expect(a.frac).toBeCloseTo(0.5, 5);
    expect(a.offset).toBe(150);
    expect(wheelZoomAnchor(-10, { left: 0, width: 100 }, 0).frac).toBe(0);
  });
});

describe("format presets", () => {
  test("cover short-form, long-form and feed targets", () => {
    expect(FORMAT_PRESETS.map((f) => f.id)).toEqual([
      "reels",
      "tiktok",
      "shorts",
      "youtube-1080",
      "youtube-1440",
      "youtube-4k",
      "x",
      "linkedin-square",
      "linkedin-portrait",
      "feed",
      "github",
    ]);
    for (const f of FORMAT_PRESETS) {
      expect(f.width % 2).toBe(0);
      expect(f.height % 2).toBe(0);
      expect(f.fps === 30 || f.fps === 60).toBe(true);
    }
  });

  test("a format is active only while the canvas still matches it", () => {
    expect(activeFormat("reels", "9:16")?.id).toBe("reels");
    expect(activeFormat("reels", "16:9")).toBeNull();
    expect(activeFormat("nope", "9:16")).toBeNull();
    expect(activeFormat(null, "9:16")).toBeNull();
  });

  test("export options follow the format", () => {
    expect(exportOptionsFor("share", 60)).toEqual({
      preset: "share",
      fps: 60,
      max_height: SHARE_MAX_HEIGHT,
    });
    expect(exportOptionsFor("sharp", 60)).toEqual({ preset: "sharp", fps: 60 });
    expect(exportOptionsFor("share", 60, formatById("github"))).toEqual({
      preset: "share",
      fps: 30,
      max_height: 720,
      max_size_mb: 10,
    });
    expect(exportOptionsFor("share", 24, formatById("reels"), false)).toEqual({
      preset: "share",
      fps: 24,
      max_height: 1920,
      canvas_height: 1920,
      video_bitrate: 10 * MBPS,
      watermark: false,
    });
    expect(exportOptionsFor("gif", 60, formatById("youtube-4k"), true)).toEqual({
      preset: "gif",
      fps: 60,
      max_height: 2160,
      canvas_height: 2160,
      watermark: true,
    });
  });

  test("vertical follow goes full-bleed and a fit format brings the padding back", () => {
    const start = { padding: 112, radius: 18, shadow: 0.6, inset: 0, aspect: "16:9" as const };
    const reels = frameFor(formatById("reels")!, start);
    expect(reels).toMatchObject({ aspect: "9:16", reframe: "follow", padding: 0, radius: 18 });
    const back = frameFor(formatById("youtube-1080")!, reels);
    expect(back).toMatchObject({ aspect: "16:9", reframe: "fit", padding: FIT_PADDING });
    expect(frameFor(formatById("linkedin-portrait")!, start).padding).toBe(112);
    expect(frameFor(formatById("x")!, { ...start, padding: 0 }).padding).toBe(0);
  });

  test("the GitHub estimate fits short clips and warns on long ones", () => {
    expect(estimateShareBytes(30_000, 720, 30)).toBeLessThan(GITHUB_MAX_BYTES);
    expect(estimateShareBytes(180_000, 720, 30)).toBeGreaterThan(GITHUB_MAX_BYTES);
    expect(estimateShareBytes(-5, 720, 30)).toBe(0);
  });

  test("a cut longer than the platform allows gets a quiet note", () => {
    const reels = formatById("reels");
    expect(isOverDuration(reels, 179_000)).toBe(false);
    expect(isOverDuration(reels, 181_000)).toBe(true);
    expect(isOverDuration(formatById("feed"), 99 * 60_000)).toBe(false);
    expect(durationNote(reels, 60_000)).toStartWith("Up to");
    expect(durationNote(reels, 200_000)).toContain("aren’t recommended");
    expect(durationNote(formatById("x"), 150_000)).toContain("Premium");
    expect(durationNote(formatById("feed"), 99 * 60_000)).toBeNull();
    expect(durationNote(null, 1)).toBeNull();
  });
});

describe("shortcuts", () => {
  test("Ctrl+K and ⌘K open the palette", () => {
    expect(isPaletteShortcut(key("k", { ctrlKey: true }))).toBe(true);
    expect(isPaletteShortcut(key("K", { metaKey: true }))).toBe(true);
    expect(isPaletteShortcut(key("k"))).toBe(false);
    expect(isPaletteShortcut(key("k", { ctrlKey: true, altKey: true }))).toBe(false);
  });

  test("slash searches unless you are typing or holding a modifier", () => {
    expect(isSearchShortcut(key("/"), false)).toBe(true);
    expect(isSearchShortcut(key("/"), true)).toBe(false);
    expect(isSearchShortcut(key("/", { ctrlKey: true }), false)).toBe(false);
  });
});
