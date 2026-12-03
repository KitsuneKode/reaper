import { timedSegments } from "./spring";
import type { CameraSync, VideoTrimRange } from "./types";

export const CAMERA_SYNC_VERSION = 1;
const LAST_FRAME_LEAD_MS = 1;

export interface CameraTime {
  segment: number;
  cameraMs: number;
  live: boolean;
}

function usableSegments(sync: CameraSync | null | undefined) {
  if (!sync || sync.version !== CAMERA_SYNC_VERSION) return null;
  const segs = sync.segments
    .filter(
      (s) =>
        Number.isFinite(s.screen_ms) &&
        Number.isFinite(s.camera_ms) &&
        Number.isFinite(s.duration_ms) &&
        s.duration_ms > 0 &&
        s.camera_ms >= 0,
    )
    .toSorted((a, b) => a.screen_ms - b.screen_ms);
  return segs.length > 0 ? segs : null;
}

/** Screen time to camera-file time; the Rust twin is `reaper_scene::camera_time_ms`. */
export function cameraTimeMs(sync: CameraSync | null | undefined, screenMs: number): CameraTime {
  const segs = usableSegments(sync);
  if (!segs) return { segment: 0, cameraMs: Math.max(0, screenMs), live: true };
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!seg) continue;
    if (screenMs < seg.screen_ms) return { segment: i, cameraMs: seg.camera_ms, live: false };
    if (screenMs < seg.screen_ms + seg.duration_ms)
      return { segment: i, cameraMs: seg.camera_ms + (screenMs - seg.screen_ms), live: true };
  }
  const last = segs.length - 1;
  const seg = segs[last];
  const lead = seg ? Math.max(0, seg.duration_ms - LAST_FRAME_LEAD_MS) : 0;
  return { segment: last, cameraMs: (seg?.camera_ms ?? 0) + lead, live: false };
}

export interface CameraRun {
  firstFrame: number;
  endFrame: number;
  cameraMs: number;
  speed: number;
  live: boolean;
}

/** Output frames grouped by how they read the camera; twin of `reaper_scene::camera_runs`. */
export function cameraRuns(
  sync: CameraSync | null | undefined,
  trim: VideoTrimRange,
  fps: number,
): { totalFrames: number; runs: CameraRun[] } {
  const rate = Math.max(1, fps);
  const timed = timedSegments(trim);
  const totalOut = timed.reduce((acc, [a, b, s]) => acc + (b - a) / s, 0);
  const totalFrames = Math.max(1, Math.ceil((totalOut * rate) / 1000));
  const runs: CameraRun[] = [];
  let cum = 0;
  let next = 0;
  for (const [a, b, speed] of timed) {
    const outStart = cum;
    cum += (b - a) / speed;
    const end = Math.min(Math.ceil((cum * rate) / 1000), totalFrames);
    let key: string | null = null;
    for (let frame = next; frame < end; frame++) {
      const src = a + Math.max(0, (frame * 1000) / rate - outStart) * speed;
      const at = cameraTimeMs(sync, src);
      const k = `${at.segment}:${at.live}`;
      const run = runs.at(-1);
      if (k === key && run) {
        run.endFrame = frame + 1;
        continue;
      }
      key = k;
      runs.push({
        firstFrame: frame,
        endFrame: frame + 1,
        cameraMs: at.cameraMs,
        speed,
        live: at.live,
      });
    }
    next = Math.max(next, end);
  }
  return { totalFrames, runs };
}
