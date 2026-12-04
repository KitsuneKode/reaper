import { useCallback, useMemo, useRef } from "react";
import type { RedactStyle, VideoAnnotation, VideoProject } from "../../lib/types";
import { outputGeometry } from "../composite";
import { applyVideoPatch } from "./projectEdits";
import { MIN_MARK_MS, newRedaction, patchMark, type Rect } from "./redactionPlacement";
import type { UpdateProject } from "./useVideoHistory";
import type { VideoPlayer } from "./useVideoPlayer";
import type { ZoomSelection } from "./useZoomSelection";

interface MarkEditsDeps {
  player: VideoPlayer;
  selection: ZoomSelection;
  updateProject: UpdateProject;
  onFocus: () => void;
}

const marksOf = (p: VideoProject): VideoAnnotation[] => p.annotations ?? [];

/**
 * Placing and changing redactions (docs/ANNOTATIONS.md, "Editing"). A new one starts at the
 * playhead, paused, selected and centred in view; a drag on the stage previews live and
 * lands as one undo step.
 */
export function useMarkEdits({ player, selection, updateProject, onFocus }: MarkEditsDeps) {
  const { projectRef, playheadRef, renderAt, flashOsd, seekTo, setPlayingBoth } = player;
  const { markIdRef, setMarkId } = selection;
  const previewBase = useRef<VideoProject | null>(null);

  const addMarkAt = useCallback(
    (ms: number, style: RedactStyle = "pixelate") => {
      const p = projectRef.current;
      const mark = newRedaction(p, ms, outputGeometry(p), `mark-${Date.now().toString(36)}`, style);
      if (!mark) {
        flashOsd("No room for a hidden region here");
        return;
      }
      setPlayingBoth(false);
      updateProject({ annotations: [...marksOf(p), mark] });
      setMarkId(mark.id);
      onFocus();
      if (Math.abs(playheadRef.current - mark.start_ms) > 1) seekTo(mark.start_ms);
      flashOsd("Region hidden. Drag it over what to hide.");
    },
    [flashOsd, onFocus, playheadRef, projectRef, seekTo, setMarkId, setPlayingBoth, updateProject],
  );

  const addMarkAtPlayhead = useCallback(
    () => addMarkAt(playheadRef.current),
    [addMarkAt, playheadRef],
  );

  const selectMark = useCallback(
    (id: string | null) => {
      setMarkId(id);
      if (!id) return;
      onFocus();
      const mark = marksOf(projectRef.current).find((m) => m.id === id);
      const at = playheadRef.current;
      if (mark && (at < mark.start_ms || at >= mark.end_ms)) seekTo(mark.start_ms);
    },
    [onFocus, playheadRef, projectRef, seekTo, setMarkId],
  );

  const updateMark = useCallback(
    (id: string, patch: Partial<VideoAnnotation>, key?: string) =>
      updateProject({ annotations: patchMark(marksOf(projectRef.current), id, patch) }, key),
    [projectRef, updateProject],
  );

  const updateMarkRange = useCallback(
    (id: string, start_ms: number, end_ms: number) =>
      updateMark(id, { start_ms, end_ms }, `mark:${id}:range`),
    [updateMark],
  );

  const setMarkStyle = useCallback(
    (style: RedactStyle) => {
      const id = markIdRef.current;
      if (id) updateMark(id, { redact_style: style });
    },
    [markIdRef, updateMark],
  );

  /** Moves the selected mark's start or end to the playhead. */
  const setMarkEdge = useCallback(
    (side: "start" | "end") => {
      const id = markIdRef.current;
      const mark = id && marksOf(projectRef.current).find((m) => m.id === id);
      if (!mark) return;
      const at = Math.round(playheadRef.current);
      const ok =
        side === "start" ? at <= mark.end_ms - MIN_MARK_MS : at >= mark.start_ms + MIN_MARK_MS;
      if (!ok) {
        flashOsd(
          side === "start" ? "Start must come before the end" : "End must come after the start",
        );
        return;
      }
      updateMark(mark.id, side === "start" ? { start_ms: at } : { end_ms: at });
    },
    [flashOsd, markIdRef, playheadRef, projectRef, updateMark],
  );

  const deleteSelectedMark = useCallback(() => {
    const id = markIdRef.current;
    if (!id) return false;
    updateProject({ annotations: marksOf(projectRef.current).filter((m) => m.id !== id) });
    setMarkId(null);
    flashOsd("Region shown again");
    return true;
  }, [flashOsd, markIdRef, projectRef, setMarkId, updateProject]);

  const previewMarkRect = useCallback(
    (id: string, [x1, y1, x2, y2]: Rect) => {
      const base = previewBase.current ?? projectRef.current;
      previewBase.current = base;
      projectRef.current = applyVideoPatch(base, {
        annotations: patchMark(marksOf(base), id, { x1, y1, x2, y2 }),
      });
      renderAt(playheadRef.current);
    },
    [playheadRef, projectRef, renderAt],
  );

  const endMarkPreview = useCallback(() => {
    const base = previewBase.current;
    previewBase.current = null;
    if (base) projectRef.current = base;
    return base !== null;
  }, [projectRef]);

  const commitMarkRect = useCallback(
    (id: string, [x1, y1, x2, y2]: Rect) => {
      endMarkPreview();
      updateMark(id, { x1, y1, x2, y2 });
    },
    [endMarkPreview, updateMark],
  );

  const cancelMarkPreview = useCallback(() => {
    if (endMarkPreview()) renderAt(playheadRef.current);
  }, [endMarkPreview, playheadRef, renderAt]);

  return useMemo(
    () => ({
      addMarkAt,
      addMarkAtPlayhead,
      selectMark,
      updateMark,
      updateMarkRange,
      setMarkStyle,
      setMarkEdge,
      deleteSelectedMark,
      previewMarkRect,
      commitMarkRect,
      cancelMarkPreview,
    }),
    [
      addMarkAt,
      addMarkAtPlayhead,
      selectMark,
      updateMark,
      updateMarkRange,
      setMarkStyle,
      setMarkEdge,
      deleteSelectedMark,
      previewMarkRect,
      commitMarkRect,
      cancelMarkPreview,
    ],
  );
}

export type MarkEdits = ReturnType<typeof useMarkEdits>;
