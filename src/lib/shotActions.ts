import { renderShotComposite } from "../editor/annotations";
import { exportPng, mediaUrl } from "./bridge";
import type { ScreenshotProject } from "./types";

export function safeFileName(title: string, fallback: string): string {
  return (
    title
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || fallback
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.addEventListener("load", () => resolve(img), { once: true });
    img.addEventListener("error", () => reject(new Error("Couldn’t load that screenshot")), {
      once: true,
    });
    img.src = src;
  });
}

export async function composeScreenshotPng(project: ScreenshotProject): Promise<string> {
  const src = mediaUrl(project.image_path);
  const img = src ? await loadImage(src) : null;
  const canvas = document.createElement("canvas");
  renderShotComposite(canvas, project, img, undefined, { annotations: "all" });
  return canvas.toDataURL("image/png");
}

export async function copyScreenshot(
  project: ScreenshotProject,
): Promise<{ copied: boolean; path?: string }> {
  const dataUrl = await composeScreenshotPng(project);
  return exportPng(dataUrl, `${safeFileName(project.title, project.id)}.png`, true);
}

export function shotFilePath(project: ScreenshotProject): string | null {
  return project.picture_path || project.image_path || null;
}

export function matchesQuery(
  project: { title: string; kind: string; ocr_text?: string | null },
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (project.title.toLowerCase().includes(q)) return true;
  return project.kind === "screenshot" && Boolean(project.ocr_text?.toLowerCase().includes(q));
}
