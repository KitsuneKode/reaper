import { AppWindow, Mic, Monitor, Sparkles, SquareDashed, Video } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { CaptureSource } from "../../lib/types";
import { Segmented, Switch } from "../ui";
import type { DashboardProps } from "./types";

const REPLAY_OPTIONS = [
  { value: 30, label: "30s" },
  { value: 60, label: "1m" },
  { value: 120, label: "2m" },
  { value: 180, label: "3m" },
];

const SOURCE_OPTIONS: { value: CaptureSource; label: ReactNode }[] = [
  {
    value: "screen",
    label: (
      <>
        <Monitor strokeWidth={1.75} />
        Screen
      </>
    ),
  },
  {
    value: "window",
    label: (
      <>
        <AppWindow strokeWidth={1.75} />
        Window
      </>
    ),
  },
  {
    value: "region",
    label: (
      <>
        <SquareDashed strokeWidth={1.75} />
        Region
      </>
    ),
  },
];

function MenuSwitch({
  icon,
  label,
  checked,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="menu-row">
      <span className="menu-row-label">
        {icon}
        {label}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function WindowPicker({ windows, selectedWindow, onSelectWindow }: DashboardProps) {
  const selectedExists = !selectedWindow || windows.some((w) => w.address === selectedWindow);
  return (
    <>
      <label className="sr-only" htmlFor="capture-window">
        Window to capture
      </label>
      <select
        id="capture-window"
        className="select w-full"
        value={selectedExists ? (selectedWindow ?? "") : ""}
        onChange={(e) => onSelectWindow(e.target.value || null)}
      >
        <option value="">Active window</option>
        {windows.map((w) => (
          <option key={w.address} value={w.address}>
            {w.class} — {w.title.slice(0, 48)}
          </option>
        ))}
      </select>
    </>
  );
}

function ReplayControls({
  status,
  busy,
  onStartReplay,
  onStopReplay,
  onSaveReplay,
}: DashboardProps) {
  const [seconds, setSeconds] = useState(60);
  if (status.replay_active) {
    return (
      <div className="menu-row">
        <span className="menu-live">Buffering</span>
        <span className="flex gap-1.5">
          <button type="button" className="btn btn-ghost btn-sm pressable" onClick={onStopReplay}>
            Stop
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm pressable"
            onClick={onSaveReplay}
          >
            Save clip
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="menu-row">
      <Segmented
        label="Buffer length"
        size="sm"
        value={seconds}
        options={REPLAY_OPTIONS}
        onChange={setSeconds}
      />
      <button
        type="button"
        className="btn btn-secondary btn-sm pressable"
        disabled={busy || status.recording}
        onClick={() => onStartReplay(seconds)}
      >
        Start
      </button>
    </div>
  );
}

export function CaptureMenu(props: DashboardProps) {
  return (
    <>
      <div className="menu-group">
        <span className="menu-label">Source</span>
        <Segmented<CaptureSource>
          label="Capture source"
          full
          value={props.source}
          onChange={props.onSourceChange}
          options={SOURCE_OPTIONS}
        />
        {props.source === "window" && <WindowPicker {...props} />}
      </div>
      <div className="menu-group">
        <MenuSwitch
          icon={<Mic strokeWidth={1.75} />}
          label="Microphone"
          checked={props.micEnabled}
          onChange={props.onToggleMic}
        />
        <MenuSwitch
          icon={<Video strokeWidth={1.75} />}
          label="Camera"
          checked={props.webcamEnabled}
          onChange={props.onToggleWebcam}
        />
        <MenuSwitch
          icon={<Sparkles strokeWidth={1.75} />}
          label="Auto-zoom on clicks"
          checked={props.autoZoom}
          onChange={props.onToggleAutoZoom}
        />
      </div>
      <div className="menu-group">
        <span className="menu-label">Replay buffer</span>
        <ReplayControls {...props} />
      </div>
    </>
  );
}
