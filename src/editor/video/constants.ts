import type {
  ExportOptions,
  ExportPreset,
  FrameAspect,
  FrameStyle,
  Reframe,
  TransitionStyle,
  WebcamPlacement,
} from "../../lib/types";
import { formatDuration } from "../../lib/spring";

export type InspectorTab = "canvas" | "motion" | "audio" | "camera";

export const HOLD_MS = 220;
export const TAP_SLOP_PX = 4;
export const SKIP_MS = 1000;
export const SHUTTLE_MAX = 4;
export const HOVER_W = 208;
/** Space between the timeline panel and the frame preview above it. */
export const HOVER_GAP = 8;
export const FILM_TRACK_H = 52;
/** Height of the video track row (.ve-track-video); film tiles cover it. */
export const VIDEO_TRACK_H = 54;
export const WAVE_H = 12;
export const TL_ZOOM_MIN = 1;
export const TL_ZOOM_MAX = 8;
export const SPEEDS = [1, 1.25, 1.5, 2];
export const COMPACT_QUERY = "(max-width: 1023px)";

export const DEFAULT_EXPORT_PRESET: ExportPreset = "share";
export const SHARE_MAX_HEIGHT = 1080;

export const EXPORT_PRESETS: { value: ExportPreset; label: string; hint: string }[] = [
  { value: "share", label: "Share (H.264)", hint: "Share · 1080p H.264, plays everywhere" },
  {
    value: "sharp",
    label: "Master (HEVC)",
    hint: "Master · source size, 10-bit HEVC (8-bit fallback)",
  },
  {
    value: "showcase",
    label: "Showcase (AV1)",
    hint: "Showcase · source size, 10-bit AV1 (8-bit fallback)",
  },
  { value: "gif", label: "GIF", hint: "GIF · silent loop" },
];

export type FormatId =
  | "reels"
  | "tiktok"
  | "shorts"
  | "youtube-1080"
  | "youtube-1440"
  | "youtube-4k"
  | "x"
  | "linkedin-square"
  | "linkedin-portrait"
  | "feed"
  | "github";

export type FormatGroup = "short" | "long" | "feed";

export interface WebcamDefault {
  layout: WebcamPlacement;
  x: number;
  y: number;
  size: number;
}

export interface FormatPreset {
  id: FormatId;
  group: FormatGroup;
  label: string;
  hint: string;
  aspect: FrameAspect;
  reframe: Reframe;
  width: number;
  height: number;
  fps: number;
  bitrate?: number;
  maxSizeMb?: number;
  maxBytes?: number;
  maxDurationMs: number | null;
  durationNote: string;
  webcam: WebcamDefault;
}

export const GITHUB_MAX_MB = 10;
export const BYTES_PER_MB = 1_000_000;
export const GITHUB_MAX_BYTES = GITHUB_MAX_MB * BYTES_PER_MB;
export const MBPS = 1_000_000;
const MINUTE = 60_000;

const VERTICAL_CAM: WebcamDefault = { layout: "bubble", x: 0.8, y: 0.17, size: 0.12 };
const CORNER_CAM: WebcamDefault = { layout: "bubble", x: 0.88, y: 0.8, size: 0.2 };
const FEED_CAM: WebcamDefault = { layout: "bubble", x: 0.85, y: 0.82, size: 0.18 };

export const PLATFORM_LIMITS_CHECKED = "December 2026";

export const FORMAT_PRESETS: FormatPreset[] = [
  {
    id: "reels",
    group: "short",
    label: "Reels",
    hint: "Instagram Reels · 1080×1920, 30 fps",
    aspect: "9:16",
    reframe: "follow",
    width: 1080,
    height: 1920,
    fps: 30,
    bitrate: 10 * MBPS,
    maxDurationMs: 3 * MINUTE,
    durationNote: "Reels longer than 3 minutes aren’t recommended to new viewers.",
    webcam: VERTICAL_CAM,
  },
  {
    id: "tiktok",
    group: "short",
    label: "TikTok",
    hint: "TikTok · 1080×1920, 30 fps",
    aspect: "9:16",
    reframe: "follow",
    width: 1080,
    height: 1920,
    fps: 30,
    bitrate: 10 * MBPS,
    maxDurationMs: 60 * MINUTE,
    durationNote: "TikTok uploads stop at 60 minutes.",
    webcam: VERTICAL_CAM,
  },
  {
    id: "shorts",
    group: "short",
    label: "Shorts",
    hint: "YouTube Shorts · 1080×1920, 60 fps",
    aspect: "9:16",
    reframe: "follow",
    width: 1080,
    height: 1920,
    fps: 60,
    bitrate: 12 * MBPS,
    maxDurationMs: 3 * MINUTE,
    durationNote: "Over 3 minutes, YouTube treats a vertical video as a regular one.",
    webcam: VERTICAL_CAM,
  },
  {
    id: "youtube-1080",
    group: "long",
    label: "YouTube 1080p",
    hint: "YouTube · 1920×1080, 60 fps",
    aspect: "16:9",
    reframe: "fit",
    width: 1920,
    height: 1080,
    fps: 60,
    bitrate: 12 * MBPS,
    maxDurationMs: 15 * MINUTE,
    durationNote: "Videos over 15 minutes need a verified YouTube account.",
    webcam: CORNER_CAM,
  },
  {
    id: "youtube-1440",
    group: "long",
    label: "1440p",
    hint: "YouTube · 2560×1440, 60 fps",
    aspect: "16:9",
    reframe: "fit",
    width: 2560,
    height: 1440,
    fps: 60,
    bitrate: 24 * MBPS,
    maxDurationMs: 15 * MINUTE,
    durationNote: "Videos over 15 minutes need a verified YouTube account.",
    webcam: CORNER_CAM,
  },
  {
    id: "youtube-4k",
    group: "long",
    label: "4K",
    hint: "YouTube · 3840×2160, 60 fps",
    aspect: "16:9",
    reframe: "fit",
    width: 3840,
    height: 2160,
    fps: 60,
    bitrate: 53 * MBPS,
    maxDurationMs: 15 * MINUTE,
    durationNote: "Videos over 15 minutes need a verified YouTube account.",
    webcam: CORNER_CAM,
  },
  {
    id: "x",
    group: "long",
    label: "X",
    hint: "X · 1920×1080, 60 fps",
    aspect: "16:9",
    reframe: "fit",
    width: 1920,
    height: 1080,
    fps: 60,
    bitrate: 10 * MBPS,
    maxDurationMs: 140_000,
    durationNote: "X takes 2 min 20 s without a Premium plan.",
    webcam: CORNER_CAM,
  },
  {
    id: "linkedin-square",
    group: "feed",
    label: "LinkedIn 1:1",
    hint: "LinkedIn feed · 1080×1080, 30 fps",
    aspect: "1:1",
    reframe: "fit",
    width: 1080,
    height: 1080,
    fps: 30,
    bitrate: 8 * MBPS,
    maxDurationMs: 15 * MINUTE,
    durationNote: "LinkedIn takes videos up to 15 minutes.",
    webcam: FEED_CAM,
  },
  {
    id: "linkedin-portrait",
    group: "feed",
    label: "LinkedIn 4:5",
    hint: "LinkedIn and Instagram portrait · 1080×1350, 30 fps",
    aspect: "4:5",
    reframe: "fit",
    width: 1080,
    height: 1350,
    fps: 30,
    bitrate: 8 * MBPS,
    maxDurationMs: 15 * MINUTE,
    durationNote: "LinkedIn takes videos up to 15 minutes.",
    webcam: FEED_CAM,
  },
  {
    id: "feed",
    group: "feed",
    label: "Square",
    hint: "Square feed post · 1080×1080, 30 fps",
    aspect: "1:1",
    reframe: "fit",
    width: 1080,
    height: 1080,
    fps: 30,
    bitrate: 8 * MBPS,
    maxDurationMs: null,
    durationNote: "",
    webcam: FEED_CAM,
  },
  {
    id: "github",
    group: "feed",
    label: "GitHub",
    hint: "README and PR uploads · 720p at 30 fps, sized for the 10 MB limit",
    aspect: "auto",
    reframe: "fit",
    width: 1280,
    height: 720,
    fps: 30,
    maxSizeMb: GITHUB_MAX_MB,
    maxBytes: GITHUB_MAX_BYTES,
    maxDurationMs: null,
    durationNote: "",
    webcam: CORNER_CAM,
  },
];

export const FORMAT_GROUPS: { value: FormatGroup; label: string }[] = [
  { value: "short", label: "Short-form" },
  { value: "long", label: "Long-form" },
  { value: "feed", label: "Feed" },
];

export function formatById(id: string | null | undefined): FormatPreset | null {
  return FORMAT_PRESETS.find((f) => f.id === id) ?? null;
}

export function activeFormat(
  id: string | null | undefined,
  aspect: FrameAspect,
): FormatPreset | null {
  const format = formatById(id);
  return format && format.aspect === aspect ? format : null;
}

export function isOverDuration(format: FormatPreset | null, durationMs: number): boolean {
  return Boolean(format?.maxDurationMs && durationMs > format.maxDurationMs);
}

export function durationNote(format: FormatPreset | null, outMs: number): string | null {
  if (!format?.maxDurationMs) return null;
  if (isOverDuration(format, outMs))
    return `This cut runs ${formatDuration(outMs)}. ${format.durationNote}`;
  return `Up to ${formatDuration(format.maxDurationMs)} on ${format.label}.`;
}

export const FIT_PADDING = 48;

export function frameFor(next: FormatPreset, frame: FrameStyle): FrameStyle {
  const leavingFollow = frame.reframe === "follow" && frame.padding === 0;
  const padding = next.reframe === "follow" ? 0 : leavingFollow ? FIT_PADDING : frame.padding;
  return { ...frame, aspect: next.aspect, reframe: next.reframe, padding };
}

export function exportOptionsFor(
  preset: ExportPreset,
  fps: number,
  format?: FormatPreset | null,
  watermark?: boolean,
): ExportOptions {
  const mark = watermark === undefined ? {} : { watermark };
  if (format) {
    const fixed = format.aspect !== "auto";
    return {
      preset,
      fps: Math.min(fps, format.fps),
      max_height: format.height,
      ...(fixed ? { canvas_height: format.height } : {}),
      ...(format.bitrate && preset !== "gif" ? { video_bitrate: format.bitrate } : {}),
      ...(format.maxSizeMb ? { max_size_mb: format.maxSizeMb } : {}),
      ...mark,
    };
  }
  return preset === "share"
    ? { preset, fps, max_height: SHARE_MAX_HEIGHT, ...mark }
    : { preset, fps, ...mark };
}

const SHARE_BITS_PER_PIXEL = 0.06;

export function estimateShareBytes(durationMs: number, height: number, fps: number): number {
  const width = Math.round((height * 16) / 9);
  const bitsPerSecond = width * height * fps * SHARE_BITS_PER_PIXEL;
  return Math.round((bitsPerSecond / 8) * (Math.max(0, durationMs) / 1000));
}

export const FRAME_ASPECTS: { value: FrameAspect; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "16:9", label: "16:9" },
  { value: "21:9", label: "21:9" },
  { value: "4:3", label: "4:3" },
  { value: "1:1", label: "1:1" },
  { value: "4:5", label: "4:5" },
  { value: "9:16", label: "9:16" },
];

export const TRANSITION_LABEL: Record<TransitionStyle, string> = {
  cut: "Cut",
  fade: "Fade",
  dissolve: "Dissolve",
  "zoom-punch": "Punch",
};

export const TRANSITIONS: TransitionStyle[] = ["cut", "fade", "dissolve", "zoom-punch"];

export const INSPECTOR_TABS: { value: InspectorTab; label: string }[] = [
  { value: "canvas", label: "Canvas" },
  { value: "motion", label: "Motion" },
  { value: "audio", label: "Audio" },
  { value: "camera", label: "Camera" },
];

export function isInspectorTab(v: unknown): v is InspectorTab {
  return v === "canvas" || v === "motion" || v === "audio" || v === "camera";
}
