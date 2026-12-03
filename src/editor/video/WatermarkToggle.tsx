import { Check } from "lucide-react";
import { useId, useState } from "react";
import { Hint } from "../../components/hint";
import { setWatermarkPreference } from "../../lib/watermark";

interface WatermarkToggleProps {
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}

export const WATERMARK_HINT_ON = "Helps other people find Reaper. Click to turn off.";
export const WATERMARK_HINT_OFF = "Adds “Shot on REAPER” to the corner of exports.";

export function WatermarkToggle({ on, onChange, disabled }: WatermarkToggleProps) {
  const [announce, setAnnounce] = useState("");
  const hintId = useId();

  const toggle = () => {
    const next = !on;
    setWatermarkPreference(next);
    onChange(next);
    setAnnounce(next ? "Shot on REAPER mark on" : "Shot on REAPER mark off");
  };

  const hint = on ? WATERMARK_HINT_ON : WATERMARK_HINT_OFF;
  return (
    <div className="wm-row">
      <Hint label={hint} side="left">
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          aria-describedby={hintId}
          disabled={disabled}
          className="wm-toggle"
          onClick={toggle}
        >
          <span className="wm-box" aria-hidden="true">
            <Check className="wm-check" strokeWidth={1.75} />
          </span>
          <span className="wm-label">
            Shot on <span className="wm-brand">REAPER</span>
          </span>
          <span className="wm-state tnum">{on ? "On" : "Off"}</span>
        </button>
      </Hint>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
      <span className="sr-only" role="status">
        {announce}
      </span>
    </div>
  );
}
