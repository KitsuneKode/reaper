import type { ExportPreset, Reframe, VideoProject } from "../../lib/types";
import {
  baseLayout,
  exportLayout,
  exportOutHeight,
  layoutInputOf,
  safeInsets,
} from "../../lib/format";
import type { OutputGeometry } from "../composite";
import { exportOptionsFor, type FormatPreset } from "./constants";

export function exportSizeLabel(
  project: VideoProject,
  preset: ExportPreset,
  format: FormatPreset | null,
): string {
  const opts = exportOptionsFor(preset, project.fps, format);
  const input = layoutInputOf(project);
  const l = exportLayout(input, exportOutHeight(input, opts.canvas_height, opts.max_height));
  return `${l.outW}×${l.outH} · ${opts.fps} fps`;
}

export const REFRAME_OPTIONS: { value: Reframe; label: string; hint: string }[] = [
  { value: "follow", label: "Follow", hint: "Crop to the canvas and follow the cursor and zooms" },
  { value: "fit", label: "Fit", hint: "Show the whole recording over the backdrop" },
];

export function followCrops(project: VideoProject): boolean {
  const [vw, vh] = baseLayout({ ...layoutInputOf(project), reframe: "follow" }).view;
  return vw < 0.99 || vh < 0.99;
}

export interface SafeZone {
  key: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export function safeZones(geo: OutputGeometry, format: string | null | undefined): SafeZone[] {
  const i = safeInsets(format);
  if (!i) return [];
  const { outW: w, outH: h } = geo;
  const top = Math.round(i.top * h);
  const bottom = Math.round(i.bottom * h);
  const right = Math.round(i.right * w);
  return [
    { key: "top", label: "Top bar", left: 0, top: 0, width: w, height: top },
    {
      key: "bottom",
      label: "Caption and buttons",
      left: 0,
      top: h - bottom,
      width: w,
      height: bottom,
    },
    {
      key: "rail",
      label: "Actions",
      left: w - right,
      top,
      width: right,
      height: h - top - bottom,
    },
  ];
}
