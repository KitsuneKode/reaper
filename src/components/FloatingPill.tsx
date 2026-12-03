import {
  AppWindow,
  Camera,
  Focus,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  SquareDashed,
  Video,
  VideoOff,
  Webcam,
} from "lucide-react";
import { AnimatePresence, m, useDragControls } from "motion/react";
import { type ReactNode, type RefObject, useId } from "react";
import { SPRING_SMOOTH, SPRING_SNAPPY } from "../lib/motionTokens";
import { pillPrimaryLabel } from "./dashboard/model";
import { Hint } from "./hint";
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

interface RadioOption<T extends string> {
  id: T;
  label: string;
  Icon: typeof SquareDashed;
}

const SOURCES: RadioOption<CaptureSource>[] = [
  { id: "region", label: "Region", Icon: SquareDashed },
  { id: "window", label: "Window", Icon: AppWindow },
  { id: "screen", label: "Screen", Icon: Monitor },
];

const MODES: RadioOption<CaptureMode>[] = [
  { id: "screenshot", label: "Screenshot", Icon: Camera },
  { id: "video", label: "Recording", Icon: Video },
];

const MORPH = SPRING_SMOOTH;
const SLIDE = SPRING_SNAPPY;

function GripGlyph() {
  return (
    <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">
      {[2, 7, 12].map((y) =>
        [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />),
      )}
    </svg>
  );
}

function PillRadioGroup<T extends string>({
  label,
  options,
  value,
  disabled,
  layoutId,
  className,
  activeClassName,
  onChange,
}: {
  label: string;
  options: RadioOption<T>[];
  value: T;
  disabled: boolean;
  layoutId: string;
  className: string;
  activeClassName: string;
  onChange: (v: T) => void;
}) {
  return (
    <m.div layout="position" className="pill-group" role="radiogroup" aria-label={label}>
      {options.map(({ id, label: optionLabel, Icon }) => (
        <Hint key={id} label={optionLabel}>
          <button
            type="button"
            role="radio"
            aria-checked={value === id}
            aria-label={optionLabel}
            disabled={disabled}
            className={className}
            onClick={() => onChange(id)}
          >
            {value === id && (
              <m.span
                layoutId={layoutId}
                className={activeClassName}
                transition={SLIDE}
                initial={false}
              />
            )}
            <Icon strokeWidth={1.75} />
          </button>
        </Hint>
      ))}
    </m.div>
  );
}

function PillToggle({
  pressed,
  label,
  onLabel,
  offLabel,
  on,
  off,
  onClick,
}: {
  pressed: boolean;
  label: string;
  onLabel: string;
  offLabel: string;
  on: ReactNode;
  off: ReactNode;
  onClick: () => void;
}) {
  return (
    <Hint label={pressed ? onLabel : offLabel}>
      <button
        type="button"
        className="pill-btn is-solo"
        aria-pressed={pressed}
        aria-label={label}
        onClick={onClick}
      >
        {pressed ? on : off}
      </button>
    </Hint>
  );
}

function PrimaryGlyph({ recording, mode }: { recording: boolean; mode: CaptureMode }) {
  if (recording) return <span className="stop-glyph" aria-hidden="true" />;
  if (mode === "video") return <span className="rec-dot" aria-hidden="true" />;
  return <Camera className="jiggle-icon size-3.5" strokeWidth={1.75} aria-hidden="true" />;
}

function PauseButton({ paused, onClick }: { paused: boolean; onClick: () => void }) {
  return (
    <Hint label={paused ? "Resume" : "Pause"}>
      <m.button
        layout="position"
        type="button"
        className="pill-btn is-solo pill-pause"
        aria-label={paused ? "Resume" : "Pause"}
        onClick={onClick}
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.6 }}
        transition={MORPH}
      >
        {paused ? <Play strokeWidth={1.75} /> : <Pause strokeWidth={1.75} />}
      </m.button>
    </Hint>
  );
}

export function FloatingPill(props: FloatingPillProps) {
  const { mode, source, status, busy = false, standalone = false } = props;
  const controls = useDragControls();
  const uid = useId();
  const recording = status.recording;
  const primaryLabel = pillPrimaryLabel(status, mode);

  return (
    <m.div
      layout
      initial={false}
      drag={!standalone}
      dragListener={false}
      dragControls={controls}
      dragConstraints={props.constraintsRef}
      dragMomentum={false}
      dragElastic={0}
      transition={MORPH}
      className="pill"
      style={{ borderRadius: 999 }}
      role="toolbar"
      aria-label="Record or take a screenshot"
      data-testid="floating-capture-pill"
    >
      {!standalone && (
        <Hint label="Move">
          <m.div
            layout="position"
            className="pill-grip"
            aria-hidden="true"
            onPointerDown={(e) => controls.start(e)}
          >
            <GripGlyph />
          </m.div>
        </Hint>
      )}

      <PillRadioGroup
        label="Source"
        options={SOURCES}
        value={source}
        disabled={recording}
        layoutId={`${uid}-src`}
        className="pill-btn"
        activeClassName="pill-active"
        onChange={props.onSourceChange}
      />
      <PillRadioGroup
        label="Screenshot or recording"
        options={MODES}
        value={mode}
        disabled={recording}
        layoutId={`${uid}-mode`}
        className="pill-btn mode"
        activeClassName="pill-active neutral"
        onChange={props.onModeChange}
      />

      <m.span layout="position" className="pill-sep" aria-hidden="true" />

      <m.div layout="position" className="flex items-center">
        <PillToggle
          pressed={props.micEnabled}
          label="Microphone"
          onLabel="Microphone on"
          offLabel="Microphone off"
          on={<Mic strokeWidth={1.75} />}
          off={<MicOff strokeWidth={1.75} />}
          onClick={props.onToggleMic}
        />
        <PillToggle
          pressed={props.webcamEnabled}
          label="Camera"
          onLabel="Camera on"
          offLabel="Camera off"
          on={<Webcam strokeWidth={1.75} />}
          off={<VideoOff strokeWidth={1.75} />}
          onClick={props.onToggleWebcam}
        />
        <PillToggle
          pressed={props.autoZoom}
          label="Auto zoom"
          onLabel="Auto zoom on"
          offLabel="Auto zoom off"
          on={<Focus strokeWidth={1.75} />}
          off={<Focus strokeWidth={1.75} />}
          onClick={props.onToggleAutoZoom}
        />
      </m.div>

      <AnimatePresence initial={false} mode="popLayout">
        {recording && (
          <PauseButton key="pause" paused={status.paused} onClick={props.onTogglePause} />
        )}
      </AnimatePresence>

      <m.button
        layout="position"
        type="button"
        disabled={busy}
        aria-label={recording ? `Stop recording, ${primaryLabel}` : primaryLabel}
        className={`pill-primary ${recording ? "is-recording" : ""}`}
        style={{ minWidth: 82 }}
        onClick={props.onPrimaryAction}
      >
        <PrimaryGlyph recording={recording} mode={mode} />
        <span className="tnum" style={{ minWidth: 44, textAlign: "center" }}>
          {primaryLabel}
        </span>
      </m.button>
    </m.div>
  );
}
