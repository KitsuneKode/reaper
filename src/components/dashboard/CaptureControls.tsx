import { Camera, ChevronDown, Pause, Play, Video } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatPillTimer } from "../../lib/spring";
import { Spinner } from "../ui";
import { CaptureMenu } from "./CaptureMenu";
import type { DashboardProps, Space } from "./types";

type CaptureControlsProps = DashboardProps & { space: Space };

function RecordingControls({ status, busy, onQuickRecord, onTogglePause }: DashboardProps) {
  return (
    <div className="capture">
      <button
        type="button"
        className="btn btn-ghost btn-icon pressable"
        aria-label={status.paused ? "Resume recording" : "Pause recording"}
        title={status.paused ? "Resume" : "Pause"}
        onClick={onTogglePause}
      >
        {status.paused ? <Play strokeWidth={1.75} /> : <Pause strokeWidth={1.75} />}
      </button>
      <button
        type="button"
        className="btn btn-recording pressable"
        disabled={busy}
        onClick={onQuickRecord}
      >
        {busy ? <Spinner /> : <span className="stop-glyph" />}
        <span>Stop</span>
        <span className="mono tnum">{formatPillTimer(status.elapsed_ms)}</span>
      </button>
    </div>
  );
}

function useDismissableMenu() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return { open, setOpen, wrapRef, toggleRef, menuRef };
}

function PrimaryGlyph({ busy, record }: { busy: boolean; record: boolean }) {
  if (busy) return <Spinner />;
  return record ? <span className="rec-dot" /> : <Camera strokeWidth={1.9} />;
}

function IdleControls(props: CaptureControlsProps) {
  const { busy, space, onQuickRecord, onQuickScreenshot } = props;
  const menu = useDismissableMenu();
  const record = space === "video";
  return (
    <div ref={menu.wrapRef} className="capture">
      <button
        type="button"
        className="btn btn-ghost btn-icon pressable"
        disabled={busy}
        aria-label={record ? "Take a screenshot" : "Start recording"}
        title={record ? "Screenshot" : "Record"}
        onClick={record ? onQuickScreenshot : onQuickRecord}
      >
        {record ? <Camera strokeWidth={1.75} /> : <Video strokeWidth={1.75} />}
      </button>
      <div className="capture-split">
        <button
          type="button"
          className="btn btn-primary pressable capture-main"
          disabled={busy}
          onClick={record ? onQuickRecord : onQuickScreenshot}
        >
          <PrimaryGlyph busy={busy} record={record} />
          {record ? "Record" : "Capture"}
        </button>
        <button
          ref={menu.toggleRef}
          type="button"
          className="btn btn-primary pressable capture-more"
          aria-label="Capture options"
          aria-haspopup="dialog"
          aria-expanded={menu.open}
          onClick={() => menu.setOpen((o) => !o)}
        >
          <ChevronDown strokeWidth={2} />
        </button>
      </div>
      <AnimatePresence>
        {menu.open && (
          <m.div
            ref={menu.menuRef}
            className="capture-menu"
            role="dialog"
            aria-label="Capture options"
            tabIndex={-1}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ type: "spring", stiffness: 560, damping: 40 }}
          >
            <CaptureMenu {...props} />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function CaptureControls(props: CaptureControlsProps) {
  return props.status.recording ? <RecordingControls {...props} /> : <IdleControls {...props} />;
}
