import { useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  GripVertical,
  Scan,
  AppWindow,
  Monitor,
  Mic,
  MicOff,
  Sparkles,
  Camera,
  Video,
  Square,
  Pause,
  Play,
  UserRound,
} from "lucide-react";
import type { CaptureMode, CaptureSource, RecordingStatus } from "../lib/types";
import { formatPillTimer } from "../lib/spring";

interface FloatingPillProps {
  mode: CaptureMode;
  source: CaptureSource;
  micEnabled: boolean;
  webcamEnabled: boolean;
  autoZoom: boolean;
  status: RecordingStatus;
  onModeChange: (m: CaptureMode) => void;
  onSourceChange: (s: CaptureSource) => void;
  onToggleMic: () => void;
  onToggleWebcam: () => void;
  onToggleAutoZoom: () => void;
  onPrimaryAction: () => void;
  onTogglePause: () => void;
  standalone?: boolean;
}

const SOURCE_OPTIONS: { id: CaptureSource; label: string; Icon: typeof Scan }[] = [
  { id: "region", label: "Region", Icon: Scan },
  { id: "window", label: "Window", Icon: AppWindow },
  { id: "screen", label: "Screen", Icon: Monitor },
];

export function FloatingPill({
  mode,
  source,
  micEnabled,
  webcamEnabled,
  autoZoom,
  status,
  onModeChange,
  onSourceChange,
  onToggleMic,
  onToggleWebcam,
  onToggleAutoZoom,
  onPrimaryAction,
  onTogglePause,
  standalone = false,
}: FloatingPillProps) {
  const dragRef = useRef<HTMLDivElement>(null);

  return (
    <motion.div
      ref={dragRef}
      drag={!standalone}
      dragMomentum={false}
      dragElastic={0.08}
      initial={{ y: 20, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 420, damping: 32 }}
      className="floating-pill inline-flex items-center gap-1.5 px-2 py-1.5 select-none"
      style={{
        cursor: standalone ? "default" : "grab",
      }}
      data-testid="floating-capture-pill"
    >
      <div
        className="flex h-8 w-5 items-center justify-center rounded-full opacity-55 hover:opacity-100 transition-opacity"
        title="Drag capture pill anywhere"
      >
        <GripVertical className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
      </div>

      <div
        className="flex items-center gap-0.5 rounded-full p-0.5"
        style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
      >
        {SOURCE_OPTIONS.map(({ id, label, Icon }) => {
          const active = source === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSourceChange(id)}
              title={`Capture ${label}`}
              className="relative flex h-8 w-9 items-center justify-center rounded-full transition-colors cursor-pointer"
              style={{ color: active ? "var(--accent-fg)" : "var(--text-secondary)" }}
            >
              {active && (
                <motion.span
                  layoutId="reaper-pill-source"
                  transition={{ type: "spring", stiffness: 520, damping: 34 }}
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: "var(--accent)",
                    boxShadow: "0 4px 12px -2px var(--accent-ring)",
                  }}
                />
              )}
              <motion.span
                className="relative z-10 flex items-center justify-center"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.9 }}
                transition={{ type: "spring", stiffness: 500, damping: 24 }}
              >
                <Icon className="h-4 w-4" strokeWidth={2} />
              </motion.span>
            </button>
          );
        })}
      </div>

      <span className="h-5 w-px mx-0.5" style={{ background: "var(--border-subtle)" }} />

      <div
        className="flex items-center gap-0.5 rounded-full p-0.5"
        style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={() => onModeChange("screenshot")}
          title="Screenshot & Annotate"
          className="relative flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
          style={{ color: mode === "screenshot" ? "var(--text-primary)" : "var(--text-muted)" }}
        >
          {mode === "screenshot" && (
            <motion.span
              layoutId="reaper-pill-mode"
              transition={{ type: "spring", stiffness: 520, damping: 34 }}
              className="absolute inset-0 rounded-full"
              style={{ background: "var(--bg-card)", border: "1px solid var(--border-strong)" }}
            />
          )}
          <Camera className="relative z-10 h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onModeChange("video")}
          title="Launch Video Recording"
          className="relative flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
          style={{ color: mode === "video" ? "var(--text-primary)" : "var(--text-muted)" }}
        >
          {mode === "video" && (
            <motion.span
              layoutId="reaper-pill-mode"
              transition={{ type: "spring", stiffness: 520, damping: 34 }}
              className="absolute inset-0 rounded-full"
              style={{ background: "var(--bg-card)", border: "1px solid var(--border-strong)" }}
            />
          )}
          <Video className="relative z-10 h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onToggleMic}
        title={micEnabled ? "Microphone On" : "Microphone Muted"}
        className="flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer"
        style={{
          background: micEnabled ? "var(--accent-soft)" : "transparent",
          color: micEnabled ? "var(--accent)" : "var(--text-muted)",
        }}
      >
        <motion.span
          key={micEnabled ? "mic-on" : "mic-off"}
          initial={{ scale: 0.7, rotate: -10 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 24 }}
        >
          {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
        </motion.span>
      </button>

      <button
        type="button"
        onClick={onToggleWebcam}
        title={webcamEnabled ? "Webcam Face Bubble On" : "Webcam Face Bubble Off"}
        className="flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer"
        style={{
          background: webcamEnabled ? "var(--accent-soft)" : "transparent",
          color: webcamEnabled ? "var(--accent)" : "var(--text-muted)",
        }}
      >
        <UserRound className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onToggleAutoZoom}
        title={autoZoom ? "Auto-Zoom & Smooth Cursor On" : "Auto-Zoom Off"}
        className="flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer"
        style={{
          background: autoZoom ? "var(--accent-soft)" : "transparent",
          color: autoZoom ? "var(--accent)" : "var(--text-muted)",
        }}
      >
        <motion.span
          animate={{ rotate: autoZoom ? [0, 12, -8, 0] : 0, scale: autoZoom ? 1 : 0.92 }}
          transition={{ duration: 0.35 }}
        >
          <Sparkles className="h-4 w-4" />
        </motion.span>
      </button>

      <span className="h-5 w-px mx-0.5" style={{ background: "var(--border-subtle)" }} />

      <AnimatePresence mode="popLayout">
        {status.recording && (
          <motion.button
            key="pause-btn"
            type="button"
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.7, opacity: 0 }}
            onClick={onTogglePause}
            title={status.paused ? "Resume recording" : "Pause recording"}
            className="flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
            style={{ background: "var(--bg-well)", color: "var(--text-primary)" }}
          >
            {status.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </motion.button>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.96 }}
        onClick={onPrimaryAction}
        className="flex h-8 items-center gap-2 rounded-full px-3.5 text-xs font-semibold tracking-tight cursor-pointer tabular-nums"
        style={{
          background: status.recording
            ? "#ef4444"
            : mode === "video"
              ? "var(--text-primary)"
              : "var(--accent)",
          color: status.recording
            ? "#ffffff"
            : mode === "video"
              ? "var(--bg-card)"
              : "var(--accent-fg)",
        }}
      >
        {status.recording ? (
          <>
            <Square className="h-2.5 w-2.5 fill-current" />
            <span>{formatPillTimer(status.elapsed_ms)}</span>
          </>
        ) : mode === "video" ? (
          <>
            <span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]" />
            <span>Record</span>
          </>
        ) : (
          <>
            <Camera className="h-3.5 w-3.5" />
            <span>Snap</span>
          </>
        )}
      </motion.button>
    </motion.div>
  );
}
