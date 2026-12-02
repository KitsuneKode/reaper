import { ArrowLeft, PanelRightClose, PanelRightOpen, Redo2, Undo2 } from "lucide-react";
import { RevealButton } from "../../components/RevealButton";
import { Mark } from "../../components/ui";
import { revealPathOf } from "../../lib/files";
import type { VideoProject } from "../../lib/types";
import { type EditorNote, ExportControls } from "./ExportControls";
import type { VideoHistory } from "./useVideoHistory";

interface VideoHeaderProps {
  project: VideoProject;
  history: VideoHistory;
  note: EditorNote | null;
  canReveal: boolean;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onBack: () => void;
  onNote: (note: EditorNote) => void;
  onFlushSave?: (id: string) => Promise<number | undefined>;
  onExported?: (path: string) => void;
}

function NoteBanner({
  note,
  canReveal,
  onError,
}: {
  note: EditorNote | null;
  canReveal: boolean;
  onError: (message: string) => void;
}) {
  const revealPath = canReveal ? note?.revealPath : null;
  const tone = note?.error ? "is-error" : "";
  return (
    <div role="status" aria-live="polite" className={`ve-note ${note ? "is-visible" : ""} ${tone}`}>
      {note && (
        <span
          className={`status-dot ${note.error ? "bg-[var(--danger)]" : "bg-[var(--ok)]"}`}
          aria-hidden="true"
        />
      )}
      <span className="truncate">{note?.text}</span>
      {revealPath && (
        <RevealButton
          path={revealPath}
          onError={onError}
          label="Show in Files"
          className="btn btn-ghost btn-icon btn-sm pressable note-action"
        />
      )}
    </div>
  );
}

export function VideoHeader({
  project,
  history,
  note,
  canReveal,
  inspectorOpen,
  onToggleInspector,
  onBack,
  onNote,
  onFlushSave,
  onExported,
}: VideoHeaderProps) {
  const sourcePath = canReveal ? revealPathOf(project) : null;
  const onRevealError = (text: string) => onNote({ text, error: true });
  const inspectorLabel = inspectorOpen ? "Hide inspector" : "Show inspector";
  return (
    <header className="ve-header">
      <div className="ve-header-l">
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable"
          aria-label="Back to library"
          title="Library"
          onClick={onBack}
        >
          <ArrowLeft strokeWidth={1.75} />
        </button>
        <Mark size={22} />
        <span className="ve-crumb ve-hide-sm">Recordings</span>
        <span className="ve-crumb-sep ve-hide-sm" aria-hidden="true">
          /
        </span>
        <input
          aria-label="Project title"
          value={project.title}
          placeholder="Untitled"
          onChange={(e) => history.updateProject({ title: e.target.value })}
          className="ve-title"
          spellCheck={false}
        />
      </div>
      <div className="ve-header-r">
        <NoteBanner note={note} canReveal={canReveal} onError={onRevealError} />
        <div className="ve-hide-sm flex items-center">
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!history.canUndo}
            onClick={history.undo}
          >
            <Undo2 strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!history.canRedo}
            onClick={history.redo}
          >
            <Redo2 strokeWidth={1.75} />
          </button>
          {sourcePath && <RevealButton path={sourcePath} onError={onRevealError} />}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable ve-hide-compact"
          aria-label={inspectorLabel}
          aria-expanded={inspectorOpen}
          aria-controls="ve-inspector"
          title={inspectorLabel}
          onClick={onToggleInspector}
        >
          {inspectorOpen ? (
            <PanelRightClose strokeWidth={1.75} />
          ) : (
            <PanelRightOpen strokeWidth={1.75} />
          )}
        </button>
        <span className="ve-sep ve-hide-sm" aria-hidden="true" />
        <ExportControls
          project={project}
          onFlushSave={onFlushSave}
          onNote={onNote}
          onExported={onExported}
        />
      </div>
    </header>
  );
}
