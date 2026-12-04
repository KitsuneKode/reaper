import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VideoAnnotation, ZoomKeyframe } from "../../lib/types";

const NO_MARKS: VideoAnnotation[] = [];

/**
 * What the editor has selected: one zoom or one mark (a redaction), never both. Picking
 * either clears the other.
 */
export function useZoomSelection(zooms: ZoomKeyframe[], marks: VideoAnnotation[] = NO_MARKS) {
  const [selectedId, setZoomId] = useState<string | null>(null);
  const [markId, setMarkIdState] = useState<string | null>(null);
  const [aimMode, setAimMode] = useState(false);
  const selectedZoom = zooms.find((z) => z.id === selectedId) ?? null;
  const validId = selectedZoom ? selectedZoom.id : null;
  const selectedMark = marks.find((m) => m.id === markId) ?? null;
  const validMarkId = selectedMark ? selectedMark.id : null;
  const selectedIdRef = useRef<string | null>(validId);
  const markIdRef = useRef<string | null>(validMarkId);

  useEffect(() => {
    selectedIdRef.current = validId;
    markIdRef.current = validMarkId;
  }, [validId, validMarkId]);

  const setSelectedId = useCallback((id: string | null) => {
    setZoomId(id);
    if (id !== null) setMarkIdState(null);
  }, []);

  const setMarkId = useCallback((id: string | null) => {
    setMarkIdState(id);
    if (id !== null) {
      setZoomId(null);
      setAimMode(false);
    }
  }, []);

  const clearSelection = useCallback(() => {
    setZoomId(null);
    setMarkIdState(null);
    setAimMode(false);
  }, []);

  const aimActive = aimMode && validId !== null;
  return useMemo(
    () => ({
      selectedId: validId,
      selectedIdRef,
      selectedZoom,
      setSelectedId,
      markId: validMarkId,
      markIdRef,
      selectedMark,
      setMarkId,
      aimMode,
      setAimMode,
      aimActive,
      clearSelection,
    }),
    [
      validId,
      selectedZoom,
      setSelectedId,
      validMarkId,
      selectedMark,
      setMarkId,
      aimMode,
      aimActive,
      clearSelection,
    ],
  );
}

export type ZoomSelection = ReturnType<typeof useZoomSelection>;
