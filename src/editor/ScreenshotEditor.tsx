import { useCallback, useEffect, useRef, useState } from "react";
import { useEditorNote } from "../hooks/useEditorNote";
import { mediaUrl } from "../lib/bridge";
import type { AnnotationItem, AnnotationTool, ScreenshotProject } from "../lib/types";
import { type RedactStyle, shotGeometry, shotUnit } from "./annotations";
import { DEFAULT_COLOR } from "./screenshot/constants";
import { keepSelection } from "./screenshot/geometry";
import { ShotCanvas, type ShotDims } from "./screenshot/ShotCanvas";
import { ShotHeader } from "./screenshot/ShotHeader";
import { ShotInspector } from "./screenshot/ShotInspector";
import { ShotToolbar } from "./screenshot/ShotToolbar";
import { useShotDrawing } from "./screenshot/useShotDrawing";
import { useShotExport } from "./screenshot/useShotExport";
import { useShotHistory } from "./screenshot/useShotHistory";
import { useShotImage } from "./screenshot/useShotImage";
import { useShotKeyboard } from "./screenshot/useShotKeyboard";

interface ScreenshotEditorProps {
  project: ScreenshotProject;
  onChange: (next: ScreenshotProject) => void;
  onBack: () => void;
  canReveal?: boolean;
}

export function ScreenshotEditor({
  project,
  onChange,
  onBack,
  canReveal = false,
}: ScreenshotEditorProps) {
  const [tool, setTool] = useState<AnnotationTool>("arrow");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [redactStyle, setRedactStyle] = useState<RedactStyle>("pixelate");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const projectRef = useRef(project);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const { W, H, pad, outW, outH } = shotGeometry(project);
  const dims: ShotDims = { W, H, pad, outW, outH, u: shotUnit(W, H) };
  const img = useShotImage(mediaUrl(project.image_path));
  const history = useShotHistory(projectRef, onChange);
  const notify = useEditorNote(canReveal);
  const output = useShotExport({ projectRef, img, onChange, onBack, notify });
  const drawing = useShotDrawing({
    tool,
    color,
    strokeWidth,
    redactStyle,
    W,
    H,
    u: dims.u,
    annotations: project.annotations,
    projectRef,
    history,
    setSelectedId,
  });
  const selected = project.annotations.find((a) => a.id === selectedId) ?? null;

  const restoreWith = useCallback((list: AnnotationItem[] | null) => {
    if (list) setSelectedId((id) => keepSelection(id, list));
  }, []);
  const { undo: undoMarks, redo: redoMarks } = history;
  const undo = useCallback(() => restoreWith(undoMarks()), [undoMarks, restoreWith]);
  const redo = useCallback(() => restoreWith(redoMarks()), [redoMarks, restoreWith]);

  const deleteSelected = () => {
    if (!selected) return false;
    history.commit(projectRef.current.annotations.filter((a) => a.id !== selected.id));
    setSelectedId(null);
    return true;
  };

  const patchSelected = (patch: Partial<AnnotationItem>) => {
    if (!selected) return;
    const merged = { ...selected, ...patch };
    history.commit(projectRef.current.annotations.map((a) => (a.id === merged.id ? merged : a)));
  };

  useShotKeyboard({
    undo,
    redo,
    copyAndClose: () => void output.exportImage(true, true),
    deleteSelected,
    escape: () => {
      if (drawing.draft) drawing.setDraft(null);
      else if (selected) setSelectedId(null);
      else setTool("select");
    },
    selectTool: setTool,
  });

  return (
    <div className="shell flex h-full w-full flex-col gap-2.5 overflow-hidden">
      <ShotHeader
        project={project}
        width={W}
        height={H}
        tool={tool}
        onToolChange={setTool}
        history={history}
        output={output}
        canReveal={canReveal}
        onTitle={(title) => onChange({ ...project, title })}
        onBack={onBack}
        onUndo={undo}
        onRedo={redo}
      />

      <div className="flex shrink-0 justify-center lg:hidden">
        <ShotToolbar tool={tool} onToolChange={setTool} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 lg:flex-row">
        <ShotCanvas
          project={project}
          img={img}
          dims={dims}
          tool={tool}
          color={color}
          selected={selected}
          drawing={drawing}
        />
        <ShotInspector
          project={project}
          selected={selected}
          style={{ color, strokeWidth, redactStyle, setColor, setStrokeWidth, setRedactStyle }}
          onChange={onChange}
          onPatchSelected={patchSelected}
          onDeleteSelected={() => void deleteSelected()}
        />
      </div>
    </div>
  );
}
