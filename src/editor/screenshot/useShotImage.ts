import { useCallback, useEffect, useState } from "react";
import type { RedactionCells } from "../annotations";
import {
  loadShotSource,
  readyRedactionCells,
  redactionCellsFor,
  type ShotSource,
} from "../shotRender";

export type ShotImageState = "loading" | "ready" | "failed";

export interface ShotImage {
  image: ShotSource | null;
  state: ShotImageState;
  retry: () => void;
}

type Settled = { key: string; image: ShotSource } | { key: string; failed: true };

/** The screenshot decoded off the main thread: loading, ready to draw in one go, or failed. */
export function useShotImage(src: string | null): ShotImage {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled | null>(null);
  const key = `${attempt}:${src ?? ""}`;

  useEffect(() => {
    if (!src) return;
    let active = true;
    let image: ShotSource | null = null;
    loadShotSource(src).then(
      (decoded) => {
        image = decoded;
        if (active) setSettled({ key, image: decoded });
        else if (decoded instanceof ImageBitmap) decoded.close();
      },
      () => {
        if (active) setSettled({ key, failed: true });
      },
    );
    return () => {
      active = false;
      if (image instanceof ImageBitmap) image.close();
    };
  }, [src, key]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  if (!src || settled?.key !== key) return { image: null, state: "loading", retry };
  if ("failed" in settled) return { image: null, state: "failed", retry };
  return { image: settled.image, state: "ready", retry };
}

/** The redaction cells of the source, built once it decodes, so a new redaction paints at once. */
export function useRedactionCells(
  source: ShotSource | null,
  W: number,
  H: number,
): RedactionCells | null {
  const [built, setBuilt] = useState<{
    source: ShotSource;
    key: string;
    cells: RedactionCells;
  } | null>(null);
  const key = `${W}x${H}`;
  useEffect(() => {
    if (!source) return;
    let active = true;
    void redactionCellsFor(source, W, H).then((cells) => {
      if (active) setBuilt({ source, key: `${W}x${H}`, cells });
    });
    return () => {
      active = false;
    };
  }, [source, W, H]);
  if (built && built.source === source && built.key === key) return built.cells;
  return readyRedactionCells(source, W, H);
}
