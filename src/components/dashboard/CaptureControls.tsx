import { Camera, ChevronDown, Pause, Play, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { formatPillTimer } from "../../lib/spring";
import { Hint } from "../hint";
import { CaptureMenu } from "./CaptureMenu";
import type { DashboardProps, Space } from "./types";

type CaptureControlsProps = DashboardProps & { space: Space };

const STOP_LABEL = { idle: "Stop", saving: "Saving…", failed: "Retry stop" } as const;

function RecordingControls({
  status,
  busy,
  stopState,
  onQuickRecord,
  onTogglePause,
}: DashboardProps) {
  return (
    <div className="capture">
      <Hint label={status.paused ? "Resume" : "Pause"}>
        <Button
          variant="ghost"
          size="icon"
          aria-label={status.paused ? "Resume recording" : "Pause recording"}
          onClick={onTogglePause}
        >
          {status.paused ? <Play strokeWidth={1.75} /> : <Pause strokeWidth={1.75} />}
        </Button>
      </Hint>
      <Button variant="recording" disabled={busy} onClick={onQuickRecord}>
        {busy ? <Spinner data-icon="inline-start" /> : <span className="stop-glyph" />}
        <span>{STOP_LABEL[stopState]}</span>
        <span className="mono tnum">{formatPillTimer(status.elapsed_ms)}</span>
      </Button>
    </div>
  );
}

function PrimaryGlyph({ busy, record }: { busy: boolean; record: boolean }) {
  if (busy) return <Spinner data-icon="inline-start" />;
  return record ? (
    <span className="rec-dot" aria-hidden="true" />
  ) : (
    <Camera data-icon="inline-start" strokeWidth={1.75} />
  );
}

function IdleControls(props: CaptureControlsProps) {
  const { busy, space, onQuickRecord, onQuickScreenshot } = props;
  const record = space === "video";
  return (
    <div className="capture">
      <Hint label={record ? "Screenshot" : "Record"}>
        <Button
          variant="ghost"
          size="icon"
          disabled={busy}
          aria-label={record ? "Take a screenshot" : "Start recording"}
          onClick={record ? onQuickScreenshot : onQuickRecord}
        >
          {record ? <Camera strokeWidth={1.75} /> : <Video strokeWidth={1.75} />}
        </Button>
      </Hint>
      <div className="capture-split" data-tour="record">
        <Button
          className="rounded-r-none"
          disabled={busy}
          onClick={record ? onQuickRecord : onQuickScreenshot}
        >
          <PrimaryGlyph busy={busy} record={record} />
          {record ? "Record" : "Screenshot"}
        </Button>
        <Popover>
          <PopoverTrigger
            render={
              <Button
                className="ml-px w-6.5 rounded-l-none"
                size="icon"
                aria-label="Capture options"
              />
            }
          >
            <ChevronDown strokeWidth={1.75} />
          </PopoverTrigger>
          <PopoverContent align="end" sideOffset={8} className="w-76">
            <CaptureMenu {...props} />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

export function CaptureControls(props: CaptureControlsProps) {
  return props.status.recording ? <RecordingControls {...props} /> : <IdleControls {...props} />;
}
