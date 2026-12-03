import { describe, expect, test } from "bun:test";
import {
  capabilityRows,
  engineSummary,
  fileUrlFor,
  libraryView,
  pillPrimaryLabel,
  recordingMeta,
  replayLabel,
} from "../src/components/dashboard/model";
import { toolForKey } from "../src/editor/screenshot/constants";
import {
  cropOrNull,
  isMeaningfulDraft,
  keepSelection,
  moveAnnotation,
  nextStepNumber,
  selectionRect,
  spotlightPath,
} from "../src/editor/screenshot/geometry";
import { restoreAt } from "../src/hooks/useProjectActions";
import { toastDuration } from "../src/hooks/useToast";
import { asSentence, errorText, isActivatable, isPlainSentence, isTyping } from "../src/lib/dom";
import {
  exportSummary,
  fileName,
  folderRevealTarget,
  isAbsolutePath,
  LIBRARY_FOLDERS,
  revealPathOf,
} from "../src/lib/files";
import { fitBox } from "../src/lib/geometry";
import { createDemoScreenshotProject, createDemoVideoProject } from "../src/lib/presets";
import { plural, relativeTime } from "../src/lib/time";
import type { AnnotationItem, CaptureCapabilities, RecordingStatus } from "../src/lib/types";

const ann = (over: Partial<AnnotationItem> = {}): AnnotationItem => ({
  id: "a",
  kind: "rect",
  x1: 0.1,
  y1: 0.1,
  x2: 0.3,
  y2: 0.4,
  color: "#fff",
  stroke_width: 4,
  ...over,
});

describe("reveal paths and folders", () => {
  test("folder hints point at the real Reaper folders", () => {
    expect(LIBRARY_FOLDERS.video.path).toBe("~/Videos/Reaper");
    expect(LIBRARY_FOLDERS.screenshot.path).toBe("~/Pictures/Screenshots");
  });

  test("samples and relative paths are never revealed", () => {
    expect(revealPathOf(createDemoVideoProject())).toBeNull();
    expect(revealPathOf(createDemoScreenshotProject())).toBeNull();
    const vid = { ...createDemoVideoProject(), demo_mode: false, video_path: "/v/take.mp4" };
    expect(revealPathOf(vid)).toBe("/v/take.mp4");
    expect(revealPathOf({ ...vid, video_path: "take.mp4" })).toBeNull();
  });

  test("screenshots prefer the Pictures copy over the media file", () => {
    const shot = {
      ...createDemoScreenshotProject(),
      image_path: "/data/media/s.png",
      picture_path: "/home/me/Pictures/Screenshots/s.png",
    };
    expect(revealPathOf(shot)).toBe("/home/me/Pictures/Screenshots/s.png");
    expect(revealPathOf({ ...shot, picture_path: null })).toBe("/data/media/s.png");
  });

  test("folder reveal always names its folder and prefers a known file", () => {
    const shot = {
      ...createDemoScreenshotProject(),
      image_path: "/m/s.png",
      picture_path: "/p/s.png",
    };
    expect(folderRevealTarget("video", [shot], null)).toEqual({ folder: "exports", path: null });
    expect(folderRevealTarget("video", [], "/home/me/Videos/Reaper/a.mp4")).toEqual({
      folder: "exports",
      path: "/home/me/Videos/Reaper/a.mp4",
    });
    expect(folderRevealTarget("video", [], "a.mp4").path).toBeNull();
    expect(folderRevealTarget("screenshot", [shot], null)).toEqual({
      folder: "screenshots",
      path: "/p/s.png",
    });
    expect(folderRevealTarget("screenshot", [{ ...shot, picture_path: null }], null)).toEqual({
      folder: "screenshots",
      path: null,
    });
  });

  test("path helpers", () => {
    expect(isAbsolutePath("/a/b")).toBe(true);
    expect(isAbsolutePath("~/a")).toBe(false);
    expect(isAbsolutePath("/a\0b")).toBe(false);
    expect(isAbsolutePath(null)).toBe(false);
    expect(fileName("/a/b/c.mp4")).toBe("c.mp4");
    expect(fileName("/a/b/")).toBe("/a/b/");
    expect(fileName(undefined)).toBe("");
    expect(exportSummary({ output_path: "/x/clip.mp4", size_bytes: 3 * 1024 * 1024 })).toBe(
      "Exported clip.mp4 · 3.0 MB",
    );
    expect(fileUrlFor("/home/me/a b#1.png")).toBe("file:///home/me/a%20b%231.png");
  });
});

describe("library model", () => {
  test("library view picks grid, no-matches or empty", () => {
    expect(libraryView(3, "")).toBe("grid");
    expect(libraryView(0, "  ")).toBe("empty");
    expect(libraryView(0, "foo")).toBe("no-matches");
  });

  test("recording meta lists sample, age and zooms", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    const p = { ...createDemoVideoProject(), created_at: "2026-01-10T11:58:00Z" };
    expect(recordingMeta({ ...p, zooms: [] }, false, now)).toBe("2 min ago");
    expect(recordingMeta(p, true, now)).toBe(
      `Sample · 2 min ago · ${plural(p.zooms.length, "zoom")}`,
    );
    expect(recordingMeta({ ...p, created_at: "garbage", zooms: [] }, false, now)).toBe("");
  });

  test("engine rows and summary", () => {
    const caps: CaptureCapabilities = {
      has_grim: true,
      has_slurp: false,
      has_gsr: true,
      has_ffmpeg: true,
      has_wl_copy: true,
      has_nvenc: false,
      has_av1: false,
      monitors: ["DP-1", "HDMI-A-1"],
      bridge_connected: true,
    };
    expect(capabilityRows(caps)[0]).toEqual(["Screen capture", false]);
    expect(engineSummary(caps)).toBe("2 displays");
    expect(engineSummary({ ...caps, monitors: [] })).toBe("1 display");
    expect(engineSummary({ ...caps, bridge_connected: false })).toBe("Not running");
  });

  test("pill label and replay label", () => {
    const idle: RecordingStatus = {
      recording: false,
      paused: false,
      replay_active: false,
      elapsed_ms: 0,
      fps: 60,
      preset: "sharp",
    };
    expect(pillPrimaryLabel(idle, "video")).toBe("Record");
    expect(pillPrimaryLabel(idle, "screenshot")).toBe("Capture");
    expect(
      pillPrimaryLabel({ ...idle, recording: true, elapsed_ms: 61_000 }, "screenshot"),
    ).toMatch(/1/);
    expect(replayLabel(30)).toBe("30 s");
    expect(replayLabel(120)).toBe("2 min");
  });

  test("relative time buckets", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    expect(relativeTime("2026-01-10T12:00:20Z", now)).toBe("Just now");
    expect(relativeTime("2026-01-10T09:00:00Z", now)).toBe("3 h ago");
    expect(relativeTime("2026-01-08T12:00:00Z", now)).toBe("2 d ago");
    expect(relativeTime("nope", now)).toBe("");
  });
});

describe("screenshot geometry", () => {
  test("selection boxes cover steps, text and rects", () => {
    const box = selectionRect(ann(), 1000, 500, 1);
    expect(box.x).toBeCloseTo(100, 6);
    expect(box.y).toBeCloseTo(50, 6);
    expect(box.w).toBeCloseTo(200, 6);
    expect(box.h).toBeCloseTo(150, 6);
    const step = selectionRect(ann({ kind: "step", x1: 0.5, y1: 0.5 }), 1000, 500, 1);
    expect(step.w).toBe(step.h);
    expect(step.x + step.w / 2).toBeCloseTo(500, 5);
  });

  test("spotlight path cuts a rounded hole in the full frame", () => {
    const d = spotlightPath({ x: 10, y: 10, w: 100, h: 50 }, 400, 300, 5);
    expect(d.startsWith("M 0 0 H 400 V 300 H 0 Z")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
  });

  test("drags move both corners", () => {
    expect(moveAnnotation(ann(), 0.1, -0.1)).toMatchObject({ x1: 0.2, y1: 0, x2: 0.4 });
  });

  test("step numbers continue from the highest step", () => {
    expect(nextStepNumber([])).toBe(1);
    expect(
      nextStepNumber([
        ann({ kind: "step", step_number: 4 }),
        ann({ kind: "step", step_number: 2 }),
      ]),
    ).toBe(5);
  });

  test("tiny drafts are discarded", () => {
    expect(isMeaningfulDraft(ann({ x2: 0.101, y2: 0.101 }), 1000, 1000, 1)).toBe(false);
    expect(isMeaningfulDraft(ann(), 1000, 1000, 1)).toBe(true);
  });

  test("near-identity crops are stored as none", () => {
    expect(cropOrNull({ zoom: 1, x: 0.001, y: 0 })).toBeNull();
    expect(cropOrNull({ zoom: 1.2, x: 0, y: 0 })).toEqual({ zoom: 1.2, x: 0, y: 0 });
  });

  test("selection survives undo only if the mark still exists", () => {
    expect(keepSelection("a", [ann()])).toBe("a");
    expect(keepSelection("b", [ann()])).toBeNull();
    expect(keepSelection(null, [ann()])).toBeNull();
  });

  test("tool shortcuts include every tool, including spotlight", () => {
    expect(toolForKey("l")).toBe("spotlight");
    expect(toolForKey("V")).toBe("select");
    expect(toolForKey("q")).toBeNull();
  });
});

describe("small shared helpers", () => {
  test("fitBox letterboxes by aspect and survives bad input", () => {
    expect(fitBox(1000, 1000, 2)).toEqual({ w: 1000, h: 500 });
    expect(fitBox(1000, 200, 2)).toEqual({ w: 400, h: 200 });
    expect(fitBox(100, 100, Number.NaN)).toEqual({ w: 100, h: 100 });
    expect(fitBox(-5, 100, 1)).toEqual({ w: 0, h: 0 });
  });

  test("undo delete restores at the original index", () => {
    const list = [{ id: "a" }, { id: "c" }];
    expect(restoreAt(list, { id: "b" }, 1).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(restoreAt(list, { id: "z" }, 99).map((p) => p.id)).toEqual(["a", "c", "z"]);
    expect(restoreAt([{ id: "b" }], { id: "b" }, 0)).toEqual([{ id: "b" }]);
  });

  test("toast durations", () => {
    expect(toastDuration({})).toBe(3200);
    expect(toastDuration({ error: true })).toBe(5000);
    expect(toastDuration({ action: { label: "Undo", run: () => undefined } })).toBe(6000);
    expect(toastDuration({ ms: 10 })).toBe(10);
  });

  test("dom helpers without a DOM", () => {
    expect(isTyping(null)).toBe(false);
    expect(isActivatable(null)).toBe(false);
    expect(isTyping({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(errorText(new Error(""), "fallback")).toBe("fallback");
    expect(errorText("boom", "fallback")).toBe("fallback");
    expect(errorText(new Error("bad"), "fallback")).toBe("fallback");
  });

  test("an error reaches a toast only when it was written for people", () => {
    const fallback = "Couldn’t take the screenshot. Try again.";
    for (const raw of [
      "Not Found",
      "Internal Server Error",
      "not found",
      "video_path does not exist",
      "invalid json: expected value at line 1",
      "PNG decode failed (400)",
      "Studio UI dist/ not built (run bun run build)",
    ]) {
      expect(errorText(new Error(raw), fallback)).toBe(fallback);
    }
    expect(errorText(new TypeError("Failed to fetch"), fallback)).toBe(fallback);
    const plain = "No wallpaper found. Reaper reads the current one from awww or swww.";
    expect(errorText(new Error(plain), fallback)).toBe(plain);
    expect(isPlainSentence("Another export is still running; wait for it or cancel it first")).toBe(
      true,
    );
    expect(asSentence("It didn’t reach the project")).toBe("It didn’t reach the project.");
    expect(asSentence("Done.")).toBe("Done.");
  });
});
