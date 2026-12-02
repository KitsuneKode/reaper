import { ArrowLeft, Copy, Download, Redo2, ScanText, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { RevealButton } from "../../components/RevealButton";
import { Spinner } from "../../components/ui";
import { revealPathOf } from "../../lib/files";
import { plural } from "../../lib/time";
import type { AnnotationTool, ScreenshotProject } from "../../lib/types";
import { ShotToolbar } from "./ShotToolbar";
import type { ShotExport, ShotTask } from "./useShotExport";
import type { ShotHistory } from "./useShotHistory";

interface ShotHeaderProps {
  project: ScreenshotProject;
  width: number;
  height: number;
  tool: AnnotationTool;
  onToolChange: (tool: AnnotationTool) => void;
  history: ShotHistory;
  output: ShotExport;
  canReveal: boolean;
  onTitle: (title: string) => void;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

function TaskButton({
  task,
  busy,
  primary,
  label,
  title,
  icon,
  onClick,
}: {
  task: ShotTask;
  busy: ShotTask | null;
  primary?: boolean;
  label: string;
  title?: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`btn ${primary ? "btn-primary" : "btn-secondary"} pressable`}
      disabled={busy !== null}
      aria-busy={busy === task}
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
    >
      {busy === task ? <Spinner /> : icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export function ShotBannerView({ output, canReveal }: { output: ShotExport; canReveal: boolean }) {
  const banner = output.banner;
  const revealPath = canReveal ? banner?.revealPath : null;
  return (
    <span
      role="status"
      aria-live="polite"
      className={`shot-banner ${banner ? "is-visible" : ""} ${banner?.error ? "is-error" : ""}`}
    >
      <span className="truncate">{banner?.text}</span>
      {revealPath && (
        <RevealButton
          path={revealPath}
          onError={(text) => output.flash({ text, error: true })}
          label="Show in Files"
          className="btn btn-ghost btn-icon btn-sm pressable"
        />
      )}
    </span>
  );
}

export function ShotHeader({
  project,
  width,
  height,
  tool,
  onToolChange,
  history,
  output,
  canReveal,
  onTitle,
  onBack,
  onUndo,
  onRedo,
}: ShotHeaderProps) {
  const marks = project.annotations.length;
  const sourcePath = canReveal ? revealPathOf(project) : null;
  return (
    <header className="flex h-[44px] shrink-0 items-center justify-between gap-2 pl-1 pr-1 md:gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 md:flex-initial md:gap-2">
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable shrink-0"
          aria-label="Back to library"
          title="Library"
          onClick={onBack}
        >
          <ArrowLeft strokeWidth={1.75} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <input
            aria-label="Title"
            value={project.title}
            placeholder="Untitled"
            onChange={(e) => onTitle(e.target.value)}
            className="w-full max-w-[260px] truncate rounded-[6px] border-0 bg-transparent px-1 text-[13.5px] font-semibold outline-none hover:bg-[var(--well)] focus:bg-[var(--well)]"
            spellCheck={false}
          />
          <span className="truncate px-1 text-[11px] ink-3 tnum sm:text-[11.5px]">
            {width}×{height}
            {marks ? ` · ${plural(marks, "mark")}` : ""}
          </span>
        </div>
      </div>

      <div className="hidden md:flex">
        <ShotToolbar tool={tool} onToolChange={onToolChange} layoutKey="shot-tool-desktop" />
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <ShotBannerView output={output} canReveal={canReveal} />
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable"
          aria-label="Undo"
          title="Undo  Ctrl Z"
          disabled={!history.canUndo}
          onClick={onUndo}
        >
          <Undo2 strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable"
          aria-label="Redo"
          title="Redo  Ctrl Shift Z"
          disabled={!history.canRedo}
          onClick={onRedo}
        >
          <Redo2 strokeWidth={1.75} />
        </button>
        {sourcePath && (
          <RevealButton
            path={sourcePath}
            onError={(text) => output.flash({ text, error: true })}
            className="btn btn-ghost btn-icon pressable max-sm:hidden"
          />
        )}
        <TaskButton
          task="ocr"
          busy={output.busy}
          label="OCR"
          title="Extract text with OCR and copy"
          icon={<ScanText className="jiggle-icon" strokeWidth={1.75} />}
          onClick={() => void output.recognizeText()}
        />
        <TaskButton
          task="save"
          busy={output.busy}
          label="Save"
          title="Save as PNG"
          icon={<Download className="jiggle-icon" strokeWidth={1.75} />}
          onClick={() => void output.exportImage(false)}
        />
        <TaskButton
          task="copy"
          busy={output.busy}
          primary
          label="Copy"
          title="Copy to clipboard"
          icon={<Copy className="jiggle-icon" strokeWidth={2} />}
          onClick={() => void output.exportImage(true)}
        />
      </div>
    </header>
  );
}
