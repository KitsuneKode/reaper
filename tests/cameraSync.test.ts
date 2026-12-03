import { describe, expect, test } from "bun:test";
import { cameraRuns, cameraTimeMs } from "../src/lib/cameraSync";
import type { CameraSync, VideoTrimRange } from "../src/lib/types";
import golden from "./fixtures/camera-sync-golden.json";

const EXACT = 9;

describe("camera sync matches reaper_scene", () => {
  const sync = golden.sync as CameraSync;

  test("screen time maps to the same camera time", () => {
    for (const p of golden.probes) {
      const at = cameraTimeMs(sync, p.screen_ms);
      expect(at.cameraMs).toBeCloseTo(p.camera_ms, EXACT);
      expect(at.live).toBe(p.live);
      expect(at.segment).toBe(p.segment);
    }
  });

  test("projects without sync keep the screen clock", () => {
    for (const p of golden.legacy_probes) {
      const at = cameraTimeMs(null, p.screen_ms);
      expect(at.cameraMs).toBeCloseTo(p.camera_ms, EXACT);
      expect(at.live).toBe(true);
    }
    expect(cameraTimeMs({ version: 99, segments: sync.segments }, 1000).cameraMs).toBe(1000);
  });

  test("output frames read the camera in the same runs", () => {
    const { totalFrames, runs } = cameraRuns(sync, golden.trim as VideoTrimRange, golden.fps);
    expect(totalFrames).toBe(golden.total_frames);
    expect(runs.length).toBe(golden.runs.length);
    runs.forEach((run, i) => {
      const want = golden.runs[i];
      if (!want) throw new Error(`missing run ${i}`);
      expect(run.firstFrame).toBe(want.first_frame);
      expect(run.endFrame).toBe(want.end_frame);
      expect(run.cameraMs).toBeCloseTo(want.camera_ms, EXACT);
      expect(run.speed).toBe(want.speed);
      expect(run.live).toBe(want.live);
    });
  });
});
