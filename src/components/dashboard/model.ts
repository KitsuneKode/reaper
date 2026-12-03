import type { ReaperProject } from "../../lib/types";
import { isSampleProject } from "../../lib/presets";
import { plural, relativeTime } from "../../lib/time";
import type {
  CaptureCapabilities,
  CaptureMode,
  RecordingStatus,
  VideoProject,
} from "../../lib/types";
import { formatPillTimer } from "../../lib/spring";

export type LibraryView = "grid" | "no-matches" | "empty";

export function libraryView(visible: number, query: string): LibraryView {
  if (visible > 0) return "grid";
  return query.trim() ? "no-matches" : "empty";
}

export function recordingMeta(project: VideoProject, sample: boolean, now = Date.now()): string {
  const meta = [relativeTime(project.created_at, now)];
  if (project.zooms.length) meta.push(plural(project.zooms.length, "zoom"));
  if (sample) meta.unshift("Sample");
  return meta.filter(Boolean).join(" · ");
}

export function fileUrlFor(path: string): string {
  return `file://${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function capabilityRows(c: CaptureCapabilities): [string, boolean][] {
  return [
    ["Screen capture", c.has_grim && c.has_slurp],
    ["Recorder", c.has_gsr],
    ["Encoder", c.has_ffmpeg],
    ["Hardware encode (NVENC)", c.has_nvenc],
    ["AV1", c.has_av1],
    ["Clipboard", c.has_wl_copy],
  ];
}

export function engineSummary(c: CaptureCapabilities): string {
  if (!c.bridge_connected) return "Not running";
  const n = c.monitors.length || 1;
  return `${n} display${n === 1 ? "" : "s"}`;
}

export function pillPrimaryLabel(status: RecordingStatus, mode: CaptureMode): string {
  if (status.recording) return formatPillTimer(status.elapsed_ms);
  return mode === "video" ? "Record" : "Capture";
}

export function replayLabel(seconds: number): string {
  return seconds >= 60 ? `${seconds / 60} min` : `${seconds} s`;
}

const RECENT_LIMIT = 5;

export function recentProjects(
  projects: ReaperProject[],
  limit = RECENT_LIMIT,
  now = Date.now(),
): ReaperProject[] {
  const when = (p: ReaperProject) => {
    const t = Date.parse(p.created_at);
    return Number.isFinite(t) ? Math.min(t, now) : Number.NEGATIVE_INFINITY;
  };
  return projects
    .filter((p) => !isSampleProject(p))
    .toSorted((a, b) => when(b) - when(a))
    .slice(0, limit);
}
