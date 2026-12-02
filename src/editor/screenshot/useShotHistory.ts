import { type RefObject, useCallback, useRef, useState } from "react";
import type { AnnotationItem, ScreenshotProject } from "../../lib/types";

const HISTORY_LIMIT = 100;

export function useShotHistory(
  projectRef: RefObject<ScreenshotProject>,
  onChange: (next: ScreenshotProject) => void,
) {
  const [counts, setCounts] = useState({ undo: 0, redo: 0 });
  const undoRef = useRef<AnnotationItem[][]>([]);
  const redoRef = useRef<AnnotationItem[][]>([]);

  const sync = useCallback(
    () => setCounts({ undo: undoRef.current.length, redo: redoRef.current.length }),
    [],
  );

  const apply = useCallback(
    (annotations: AnnotationItem[]) => {
      const next = { ...projectRef.current, annotations };
      projectRef.current = next;
      onChange(next);
    },
    [onChange, projectRef],
  );

  const checkpoint = useCallback(() => {
    undoRef.current.push(projectRef.current.annotations);
    if (undoRef.current.length > HISTORY_LIMIT) undoRef.current.shift();
    redoRef.current = [];
    sync();
  }, [projectRef, sync]);

  const commit = useCallback(
    (annotations: AnnotationItem[], pushHistory = true) => {
      if (pushHistory) checkpoint();
      apply(annotations);
    },
    [apply, checkpoint],
  );

  const travel = useCallback(
    (from: AnnotationItem[][], to: AnnotationItem[][]) => {
      const target = from.pop();
      if (!target) return null;
      to.push(projectRef.current.annotations);
      apply(target);
      sync();
      return target;
    },
    [apply, projectRef, sync],
  );

  const undo = useCallback(() => travel(undoRef.current, redoRef.current), [travel]);
  const redo = useCallback(() => travel(redoRef.current, undoRef.current), [travel]);

  return {
    commit,
    checkpoint,
    undo,
    redo,
    canUndo: counts.undo > 0,
    canRedo: counts.redo > 0,
  };
}

export type ShotHistory = ReturnType<typeof useShotHistory>;
