import { type RefObject, useCallback, useMemo, useRef, useState } from "react";
import type { VideoProject } from "../../lib/types";
import { applyVideoPatch, shouldCoalesce } from "./projectEdits";

const UNDO_LIMIT = 60;
const COALESCE_MS = 600;

export type UpdateProject = (patch: Partial<VideoProject>, coalesceKey?: string) => void;

export function useVideoHistory(
  projectRef: RefObject<VideoProject>,
  onChange: (next: VideoProject) => void,
  flashOsd: (msg: string) => void,
) {
  const [counts, setCounts] = useState({ undo: 0, redo: 0 });
  const undoRef = useRef<VideoProject[]>([]);
  const redoRef = useRef<VideoProject[]>([]);
  const lastEditAtRef = useRef(0);
  const lastKeyRef = useRef<string | undefined>(undefined);

  const commit = useCallback(
    (next: VideoProject) => {
      projectRef.current = next;
      onChange(next);
      setCounts({ undo: undoRef.current.length, redo: redoRef.current.length });
    },
    [onChange, projectRef],
  );

  const updateProject = useCallback<UpdateProject>(
    (patch, key) => {
      const cur = projectRef.current;
      const now = performance.now();
      if (!shouldCoalesce(lastKeyRef.current, key, now - lastEditAtRef.current, COALESCE_MS)) {
        undoRef.current.push(cur);
        if (undoRef.current.length > UNDO_LIMIT) undoRef.current.shift();
      }
      lastEditAtRef.current = now;
      lastKeyRef.current = key;
      redoRef.current = [];
      commit(applyVideoPatch(cur, patch));
    },
    [commit, projectRef],
  );

  const travel = useCallback(
    (from: VideoProject[], to: VideoProject[], label: string) => {
      const target = from.pop();
      if (!target) return;
      to.push(projectRef.current);
      lastKeyRef.current = undefined;
      commit(target);
      flashOsd(label);
    },
    [commit, flashOsd, projectRef],
  );

  const undo = useCallback(() => travel(undoRef.current, redoRef.current, "Undo"), [travel]);
  const redo = useCallback(() => travel(redoRef.current, undoRef.current, "Redo"), [travel]);

  const canUndo = counts.undo > 0;
  const canRedo = counts.redo > 0;
  return useMemo(
    () => ({ updateProject, undo, redo, canUndo, canRedo }),
    [updateProject, undo, redo, canUndo, canRedo],
  );
}

export type VideoHistory = ReturnType<typeof useVideoHistory>;
