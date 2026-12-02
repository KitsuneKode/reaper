import { type RefObject, useCallback, useRef, useState } from "react";
import { useFlash } from "../../hooks/useFlash";
import { exportPng, ocrImageRemote } from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { fileName, isAbsolutePath } from "../../lib/files";
import { safeFileName } from "../../lib/shotActions";
import type { ScreenshotProject } from "../../lib/types";
import { renderShotComposite } from "../annotations";

export interface ShotBanner {
  text: string;
  error?: boolean;
  revealPath?: string | null;
}

export type ShotTask = "copy" | "save" | "ocr";

interface ExportDeps {
  projectRef: RefObject<ScreenshotProject>;
  img: HTMLImageElement | null;
  onChange: (next: ScreenshotProject) => void;
  onBack: () => void;
}

function bannerMs(b: ShotBanner): number {
  if (b.error) return 5000;
  return b.revealPath ? 7000 : 3000;
}

export function useShotExport({ projectRef, img, onChange, onBack }: ExportDeps) {
  const [busy, setBusy] = useState<ShotTask | null>(null);
  const busyRef = useRef(false);
  const { value: banner, show } = useFlash<ShotBanner>();
  const flash = useCallback((b: ShotBanner) => show(b, bannerMs(b)), [show]);

  const exportImage = useCallback(
    async (copy: boolean, closeAfter = false) => {
      if (busyRef.current) return;
      const p = projectRef.current;
      if (p.image_path && (!img?.complete || img.naturalWidth === 0)) {
        flash({ text: "Image is still loading", error: true });
        return;
      }
      busyRef.current = true;
      setBusy(copy ? "copy" : "save");
      try {
        const c = document.createElement("canvas");
        renderShotComposite(c, p, img, undefined, { annotations: "all" });
        const name = `${safeFileName(p.title || p.id, p.id)}.png`;
        const res = await exportPng(c.toDataURL("image/png"), name, copy);
        const cur = projectRef.current;
        if (isAbsolutePath(res.path) && res.path !== cur.picture_path)
          onChange({ ...cur, picture_path: res.path });
        if (res.copied) flash({ text: "Copied to clipboard" });
        else flash({ text: `Saved ${fileName(res.path) || "PNG"}`, revealPath: res.path });
        if (closeAfter && res.copied) onBack();
      } catch (err) {
        flash({ text: errorText(err, "Export failed"), error: true });
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    },
    [flash, img, onBack, onChange, projectRef],
  );

  const recognizeText = useCallback(async () => {
    if (busyRef.current) return;
    const p = projectRef.current;
    if (!p.image_path) {
      flash({ text: "OCR runs on captured screenshots", error: true });
      return;
    }
    busyRef.current = true;
    setBusy("ocr");
    try {
      const res = await ocrImageRemote(p.image_path, true);
      if (!res.text) {
        flash({ text: "No text detected" });
        return;
      }
      const cur = projectRef.current;
      if (res.text !== cur.ocr_text) onChange({ ...cur, ocr_text: res.text });
      flash({ text: `Copied ${res.text.length.toLocaleString()} characters of text` });
    } catch (err) {
      flash({ text: errorText(err, "OCR failed"), error: true });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [flash, onChange, projectRef]);

  return { busy, banner, flash, exportImage, recognizeText };
}

export type ShotExport = ReturnType<typeof useShotExport>;
