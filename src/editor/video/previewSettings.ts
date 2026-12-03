export type PreviewQuality = "auto" | "half" | "full";

export const PREVIEW_QUALITY_KEY = "reaper:preview:quality";
export const FRAME_CLOCK_KEY = "reaper:preview:frame-clock";

export const PREVIEW_QUALITIES: readonly PreviewQuality[] = ["auto", "half", "full"];

export const QUALITY_LABEL: Record<PreviewQuality, string> = {
  auto: "Auto",
  half: "Half",
  full: "Full",
};

export const QUALITY_HINT: Record<PreviewQuality, string> = {
  auto: "Preview: the smooth proxy at screen sharpness. Click for Half",
  half: "Preview: half resolution, lightest on the machine. Click for Full",
  full: "Preview: the original recording, to check small text. Click for Auto",
};

const MAX_DPR = 2.5;

export function isPreviewQuality(v: unknown): v is PreviewQuality {
  return v === "auto" || v === "half" || v === "full";
}

export function nextQuality(q: PreviewQuality): PreviewQuality {
  return PREVIEW_QUALITIES[(PREVIEW_QUALITIES.indexOf(q) + 1) % PREVIEW_QUALITIES.length] ?? "auto";
}

/** Backing-store width of the preview canvas for a stage box `boxW` CSS pixels wide. */
export function previewCanvasWidth(
  boxW: number,
  dpr: number,
  outW: number,
  quality: PreviewQuality,
): number {
  const sharp = boxW * Math.min(MAX_DPR, dpr || 1);
  return Math.max(1, Math.min(outW, Math.round(quality === "half" ? sharp / 2 : sharp)));
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** `mm:ss:ff`, the frame within the second counted at `fps`. */
export function formatFrameTimecode(ms: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps || 30));
  const totalFrames = Math.floor((Math.max(0, ms) * rate) / 1000 + 1e-6);
  const totalSec = Math.floor(totalFrames / rate);
  const ff = totalFrames % rate;
  const mins = Math.floor(totalSec / 60);
  return `${pad2(mins)}:${pad2(totalSec % 60)}:${pad2(ff)}`;
}
