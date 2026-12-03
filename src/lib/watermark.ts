import { isBool, readJsonPref, writeJsonPref } from "./prefs";
import type { VideoProject } from "./types";

export const WATERMARK_PREF_KEY = "reaper:export:watermark";
export const WATERMARK_HOLD_MS = 700;

let current: boolean | null = null;
const listeners = new Set<() => void>();

export function watermarkPreference(): boolean {
  current ??= readJsonPref(WATERMARK_PREF_KEY, isBool, true);
  return current;
}

export function setWatermarkPreference(on: boolean) {
  current = on;
  writeJsonPref(WATERMARK_PREF_KEY, on);
  for (const listener of listeners) listener();
}

export function subscribeWatermarkPreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function forgetWatermarkPreference() {
  current = null;
}

export function effectiveWatermark(project: Pick<VideoProject, "watermark">): boolean {
  return project.watermark ?? watermarkPreference();
}
