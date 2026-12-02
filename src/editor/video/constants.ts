import type { ExportPreset, TransitionStyle } from "../../lib/types";

export type InspectorTab = "canvas" | "motion" | "audio" | "camera";

export const HOLD_MS = 220;
export const TAP_SLOP_PX = 4;
export const SKIP_MS = 5000;
export const HOVER_W = 208;
export const FILM_FRAMES = 24;
export const FILM_TRACK_H = 52;
export const WAVE_H = 12;
export const TL_ZOOM_MIN = 1;
export const TL_ZOOM_MAX = 4;
export const SPEEDS = [1, 1.25, 1.5, 2];
export const COMPACT_QUERY = "(max-width: 1023px)";

export const EXPORT_PRESETS: { value: ExportPreset; label: string }[] = [
  { value: "share", label: "Share · 1080p" },
  { value: "sharp", label: "Sharp · source" },
  { value: "showcase", label: "Showcase · high bitrate" },
  { value: "gif", label: "GIF" },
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
