import { useCallback, useEffect, useRef, useState } from "react";
import type { ZoomKeyframe } from "../../lib/types";

export function useZoomSelection(zooms: ZoomKeyframe[]) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [aimMode, setAimMode] = useState(false);
  const selectedZoom = zooms.find((z) => z.id === selectedId) ?? null;
  const validId = selectedZoom ? selectedZoom.id : null;
  const selectedIdRef = useRef<string | null>(validId);

  useEffect(() => {
    selectedIdRef.current = validId;
  }, [validId]);

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setAimMode(false);
  }, []);

  return {
    selectedId: validId,
    selectedIdRef,
    selectedZoom,
    setSelectedId,
    aimMode,
    setAimMode,
    aimActive: aimMode && validId !== null,
    clearSelection,
  };
}

export type ZoomSelection = ReturnType<typeof useZoomSelection>;
