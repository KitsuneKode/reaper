import {
  AppWindow,
  Camera,
  Focus,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Scan,
  Video,
  VideoOff,
  Webcam,
} from "lucide-react";
import { AnimatePresence, m, useDragControls } from "motion/react";
import { type RefObject, useId } from "react";
import { formatPillTimer } from "../lib/spring";
import type { CaptureMode, CaptureSource, RecordingStatus } from "../lib/types";

interface FloatingPillProps {
  mode: CaptureMode;
  source: CaptureSource;
  micEnabled: boolean;
  webcamEnabled: boolean;
  autoZoom: boolean;
  status: RecordingStatus;
  busy?: boolean;
  onModeChange: (m: CaptureMode) => void;
  onSourceChange: (s: CaptureSource) => void;
  onToggleMic: () => void;
  onToggleWebcam: () => void;
  onToggleAutoZoom: () => void;
  onPrimaryAction: () => void;
  onTogglePause: () => void;
  standalone?: boolean;
  constraintsRef?: RefObject<HTMLElement | null>;
}

const SOURCES: { id: CaptureSource; label: string; Icon: typeof Scan }[] = [
  { id: "region", label: "Region", Icon: Scan },
  { id: "window", label: "Window", Icon: AppWindow },
  { id: "screen", label: "Screen", Icon: Monitor },
];

const MORPH = { type: "spring", stiffness: 460, damping: 38, mass: 0.9 } as const;
const SLIDE = { type: "spring", stiffness: 560, damping: 42 } as const;

function GripGlyph() {
  return (
    <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">
      {[2, 7, 12].map((y) =>
        [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />),
      )}
    </svg>
  );
}

export function FloatingPill({
  mode,
  source,
  micEnabled,
  webcamEnabled,
  autoZoom,
  status,
  busy = false,
  onModeChange,
  onSourceChange,
  onToggleMic,
  onToggleWebcam,
  onToggleAutoZoom,
  onPrimaryAction,
  onTogglePause,
  standalone = false,
  constraintsRef,
}: FloatingPillProps) {
  const controls = useDragControls();
  const uid = useId();
  const recording = status.recording;

  const primaryLabel = recording
    ? formatPillTimer(status.elapsed_ms)
    : mode === "video"
      ? "Record"
      : "Capture";

  return (
    <m.div
      layout
      initial={false}
      drag={!standalone}
      dragListener={false}
      dragControls={controls}
      dragConstraints={constraintsRef}
      dragMomentum={false}
      dragElastic={0}
      transition={MORPH}
      className="pill"
      style={{ borderRadius: 999 }}
      role="toolbar"
      aria-label="Capture"
      data-testid="floating-capture-pill"
    >
      {!standalone && (
        <m.div
          layout="position"
          className="pill-grip"
          title="Move"
          aria-hidden="true"
          onPointerDown={(e) => controls.start(e)}
        >
          <GripGlyph />
        </m.div>
      )}

      <m.div layout="position" className="pill-group" role="radiogroup" aria-label="Capture area">
        {SOURCES.map(({ id, label, Icon }) => {
          const active = source === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              title={label}
              disabled={recording}
              className="pill-btn"
              onClick={() => onSourceChange(id)}
            >
              {active && (
                <m.span
                  layoutId={`${uid}-src`}
                  className="pill-active"
                  transition={SLIDE}
                  initial={false}
                />
              )}
              <Icon strokeWidth={1.75} />
            </button>
          );
        })}
      </m.div>

      <m.div layout="position" className="pill-group" role="radiogroup" aria-label="Capture type">
        {(
          [
            ["screenshot", "Screenshot", Camera],
            ["video", "Recording", Video],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              title={label}
              disabled={recording}
              className="pill-btn mode"
              onClick={() => onModeChange(id)}
            >
              {active && (
                <m.span
                  layoutId={`${uid}-mode`}
                  className="pill-active neutral"
                  transition={SLIDE}
                  initial={false}
                />
              )}
              <Icon strokeWidth={1.75} />
            </button>
          );
        })}
      </m.div>

      <m.span layout="position" className="pill-sep" aria-hidden="true" />

      <m.div layout="position" className="flex items-center">
        <button
          type="button"
          className="pill-btn is-solo"
          aria-pressed={micEnabled}
          aria-label="Microphone"
          title={micEnabled ? "Microphone on" : "Microphone off"}
          onClick={onToggleMic}
        >
          {micEnabled ? <Mic strokeWidth={1.75} /> : <MicOff strokeWidth={1.75} />}
        </button>
        <button
          type="button"
          className="pill-btn is-solo"
          aria-pressed={webcamEnabled}
          aria-label="Camera"
          title={webcamEnabled ? "Camera on" : "Camera off"}
          onClick={onToggleWebcam}
        >
          {webcamEnabled ? <Webcam strokeWidth={1.75} /> : <VideoOff strokeWidth={1.75} />}
        </button>
        <button
          type="button"
          className="pill-btn is-solo"
          aria-pressed={autoZoom}
          aria-label="Auto zoom"
          title={autoZoom ? "Auto zoom on" : "Auto zoom off"}
          onClick={onToggleAutoZoom}
        >
          <Focus strokeWidth={1.75} />
        </button>
      </m.div>

      <AnimatePresence initial={false} mode="popLayout">
        {recording && (
          <m.button
            key="pause"
            layout="position"
            type="button"
            className="pill-btn is-solo"
            aria-label={status.paused ? "Resume" : "Pause"}
            title={status.paused ? "Resume" : "Pause"}
            onClick={onTogglePause}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={MORPH}
            style={{ color: "var(--pill-ink-1)" }}
          >
            {status.paused ? <Play strokeWidth={1.75} /> : <Pause strokeWidth={1.75} />}
          </m.button>
        )}
      </AnimatePresence>

      <m.button
        layout="position"
        type="button"
        disabled={busy}
        aria-label={recording ? `Stop recording, ${primaryLabel}` : primaryLabel}
        className={`pill-primary ${recording ? "is-recording" : ""}`}
        style={{ minWidth: 82 }}
        onClick={onPrimaryAction}
      >
        {recording ? (
          <span className="stop-glyph" aria-hidden="true" />
        ) : mode === "video" ? (
          <span className="rec-dot" aria-hidden="true" />
        ) : (
          <Camera className="jiggle-icon h-[14px] w-[14px]" strokeWidth={2} aria-hidden="true" />
        )}
        <span className="tnum" style={{ minWidth: 44, textAlign: "center" }}>
          {primaryLabel}
        </span>
      </m.button>
    </m.div>
  );
}
