import { Mic, Scissors, Square, Trash2, Wand2, ZoomIn, ZoomOut } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Hint } from "../../components/hint";
import { TL_ZOOM_MAX, TL_ZOOM_MIN } from "./constants";
import { steppedTimelineZoom, timelineZoomLabel } from "./timeline";
import type { VideoEdits } from "./useVideoEdits";
import type { VideoTasks } from "./useVideoTasks";
import type { VoiceOver } from "./useVoiceOver";
import { takeLabel } from "./voiceover";

interface TimelineToolbarProps {
  edits: VideoEdits;
  tasks: VideoTasks;
  hasSelection: boolean;
  summary: string | null;
  tlZoom: number;
  onZoom: (z: number) => void;
  voice: VoiceOver;
}

const METER_BARS = [
  { id: "l2", w: 0.35 },
  { id: "l1", w: 0.7 },
  { id: "c", w: 1 },
  { id: "r1", w: 0.7 },
  { id: "r2", w: 0.35 },
];

function VoiceOverButton({ voice }: { voice: VoiceOver }) {
  const { phase, level, elapsed } = voice;
  if (phase.kind === "count") {
    return (
      <Button
        variant="recording"
        size="sm"
        aria-label={`Voice-over starts in ${phase.n}. Press to cancel.`}
        onClick={voice.toggle}
      >
        <span className="ve-vo-count tnum" aria-live="assertive">
          {phase.n}
        </span>
        <span className="ve-hide-sm">Get ready</span>
      </Button>
    );
  }
  if (phase.kind === "recording") {
    return (
      <Button variant="recording" size="sm" aria-label="Stop the voice-over" onClick={voice.toggle}>
        <Square data-icon="inline-start" strokeWidth={0} className="fill-current" />
        <span className="ve-vo-meter" aria-hidden="true">
          {METER_BARS.map((b) => (
            <span
              key={b.id}
              style={{ scale: `1 ${Math.max(0.15, Math.min(1, level * b.w * 1.6))}` }}
            />
          ))}
        </span>
        <span className="tnum">{takeLabel(elapsed)}</span>
      </Button>
    );
  }
  return (
    <Hint label="Record a voice-over from the playhead (Esc cancels)">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Record a voice-over from the playhead"
        disabled={phase.kind === "saving"}
        onClick={voice.toggle}
      >
        {phase.kind === "saving" ? <Spinner /> : <Mic strokeWidth={1.75} />}
      </Button>
    </Hint>
  );
}

function ZoomControl({ tlZoom, onZoom }: { tlZoom: number; onZoom: (z: number) => void }) {
  const fill = ((tlZoom - TL_ZOOM_MIN) / (TL_ZOOM_MAX - TL_ZOOM_MIN)) * 100;
  return (
    <div className="ve-tl-zoom">
      <Hint label="Zoom out" keys={["Ctrl", "Scroll"]}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom timeline out"
          disabled={tlZoom <= TL_ZOOM_MIN}
          onClick={() => onZoom(steppedTimelineZoom(tlZoom, -1))}
        >
          <ZoomOut strokeWidth={1.75} />
        </Button>
      </Hint>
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
      <Hint label="Zoom in" keys={["Ctrl", "Scroll"]}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom timeline in"
          disabled={tlZoom >= TL_ZOOM_MAX}
          onClick={() => onZoom(steppedTimelineZoom(tlZoom, 1))}
        >
          <ZoomIn strokeWidth={1.75} />
        </Button>
      </Hint>
      <Hint label="Fit the whole clip">
        <button
          type="button"
          className="insp-num ve-hide-sm ve-tl-zoom-val pressable"
          aria-label={`Timeline zoom ${timelineZoomLabel(tlZoom)}, reset to fit`}
          disabled={tlZoom <= TL_ZOOM_MIN}
          onClick={() => onZoom(TL_ZOOM_MIN)}
        >
          {timelineZoomLabel(tlZoom)}
        </button>
      </Hint>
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
  voice,
}: TimelineToolbarProps) {
  return (
    <div className="ve-tl-toolbar">
      <div className="flex min-w-0 items-center gap-0.5">
        <Hint label="Delete selected zoom" keys={["Del"]}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Delete selected zoom"
            disabled={!hasSelection}
            onClick={edits.deleteSelectedZoom}
          >
            <Trash2 strokeWidth={1.75} />
          </Button>
        </Hint>
        <Hint label="Cut pause at playhead" keys={["S"]}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Cut pause at playhead"
            onClick={edits.cutAtPlayhead}
          >
            <Scissors strokeWidth={1.75} />
          </Button>
        </Hint>
        <Hint label="Add zoom at playhead" keys={["Z"]}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add zoom at playhead"
            onClick={edits.addZoomAtPlayhead}
          >
            <ZoomIn strokeWidth={1.75} />
          </Button>
        </Hint>
        <VoiceOverButton voice={voice} />
        <Separator orientation="vertical" className="ve-sep" />
        <Hint label="Find long pauses in the audio">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Detect pauses"
            disabled={tasks.analyzing}
            onClick={() => void tasks.detectSilences()}
          >
            {tasks.analyzing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Wand2 data-icon="inline-start" className="jiggle-icon" strokeWidth={1.75} />
            )}
            <span className="ve-hide-sm">Detect pauses</span>
          </Button>
        </Hint>
        <span className="ve-tl-summary ve-hide-sm truncate">{summary ?? ""}</span>
      </div>
      <ZoomControl tlZoom={tlZoom} onZoom={onZoom} />
    </div>
  );
}
