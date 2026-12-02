import { Scissors, Trash2, Wand2, ZoomIn, ZoomOut } from "lucide-react";
import type { CSSProperties } from "react";
import { Spinner } from "../../components/ui";
import { TL_ZOOM_MAX, TL_ZOOM_MIN } from "./constants";
import { timelineZoomLabel } from "./timeline";
import type { VideoEdits } from "./useVideoEdits";
import type { VideoTasks } from "./useVideoTasks";

interface TimelineToolbarProps {
  edits: VideoEdits;
  tasks: VideoTasks;
  hasSelection: boolean;
  summary: string | null;
  tlZoom: number;
  onZoom: (z: number) => void;
}

function ZoomControl({ tlZoom, onZoom }: { tlZoom: number; onZoom: (z: number) => void }) {
  const fill = ((tlZoom - TL_ZOOM_MIN) / (TL_ZOOM_MAX - TL_ZOOM_MIN)) * 100;
  return (
    <div className="ve-tl-zoom">
      <button
        type="button"
        className="btn btn-ghost btn-icon btn-sm pressable"
        aria-label="Zoom timeline out"
        disabled={tlZoom <= TL_ZOOM_MIN}
        onClick={() => onZoom(tlZoom - 0.5)}
      >
        <ZoomOut strokeWidth={1.75} />
      </button>
      <input
        type="range"
        className="range"
        aria-label="Timeline zoom"
        aria-valuetext={timelineZoomLabel(tlZoom)}
        min={TL_ZOOM_MIN}
        max={TL_ZOOM_MAX}
        step={0.25}
        value={tlZoom}
        onChange={(e) => onZoom(Number(e.target.value))}
        style={{ "--fill": `${fill}%` } as CSSProperties}
      />
      <button
        type="button"
        className="btn btn-ghost btn-icon btn-sm pressable"
        aria-label="Zoom timeline in"
        disabled={tlZoom >= TL_ZOOM_MAX}
        onClick={() => onZoom(tlZoom + 0.5)}
      >
        <ZoomIn strokeWidth={1.75} />
      </button>
      <span className="insp-num ve-hide-sm ve-tl-zoom-val">{timelineZoomLabel(tlZoom)}</span>
    </div>
  );
}

export function TimelineToolbar({
  edits,
  tasks,
  hasSelection,
  summary,
  tlZoom,
  onZoom,
}: TimelineToolbarProps) {
  return (
    <div className="ve-tl-toolbar">
      <div className="flex min-w-0 items-center gap-0.5">
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm pressable"
          aria-label="Delete selected zoom"
          title="Delete selected zoom (Del)"
          disabled={!hasSelection}
          onClick={edits.deleteSelectedZoom}
        >
          <Trash2 strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm pressable"
          aria-label="Cut pause at playhead"
          title="Cut pause at playhead (S)"
          onClick={edits.cutAtPlayhead}
        >
          <Scissors strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm pressable"
          aria-label="Add zoom at playhead"
          title="Add zoom at playhead (Z)"
          onClick={edits.addZoomAtPlayhead}
        >
          <ZoomIn strokeWidth={1.75} />
        </button>
        <span className="ve-sep" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-ghost btn-sm pressable ve-detect"
          aria-label="Detect pauses"
          disabled={tasks.analyzing}
          onClick={() => void tasks.detectSilences()}
          title="Find long pauses in the audio"
        >
          {tasks.analyzing ? (
            <Spinner className="!h-3.5 !w-3.5" />
          ) : (
            <Wand2 className="jiggle-icon" strokeWidth={1.75} />
          )}
          <span className="ve-hide-sm">Detect pauses</span>
        </button>
        <span className="ve-tl-summary ve-hide-sm truncate">{summary ?? ""}</span>
      </div>
      <ZoomControl tlZoom={tlZoom} onZoom={onZoom} />
    </div>
  );
}
