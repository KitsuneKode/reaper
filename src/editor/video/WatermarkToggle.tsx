import { Check } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useId, useRef, useState } from "react";
import { Hint } from "../../components/hint";
import { useTimeout } from "../../hooks/useTimeout";
import { setWatermarkPreference, WATERMARK_HOLD_MS } from "../../lib/watermark";

interface WatermarkToggleProps {
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}

export const WATERMARK_HINT_ON = "Helps other people find Reaper. Hold to turn off.";
export const WATERMARK_HINT_OFF = "Adds “Shot on REAPER” to the corner of exports.";

const isHoldKey = (key: string) => key === " " || key === "Enter";

export function WatermarkToggle({ on, onChange, disabled }: WatermarkToggleProps) {
  const [holding, setHolding] = useState(false);
  const [announce, setAnnounce] = useState("");
  const timer = useTimeout();
  const pointerRef = useRef<number | null>(null);
  const heldOffRef = useRef(false);
  const hintId = useId();

  const commit = (next: boolean) => {
    setWatermarkPreference(next);
    onChange(next);
    setAnnounce(next ? "Shot on REAPER mark on" : "Shot on REAPER mark off");
  };

  const startHold = () => {
    if (!on || disabled || holding) return;
    setHolding(true);
    timer.start(() => {
      setHolding(false);
      heldOffRef.current = pointerRef.current !== null;
      pointerRef.current = null;
      commit(false);
    }, WATERMARK_HOLD_MS);
  };

  const cancelHold = () => {
    if (!holding) return;
    timer.cancel();
    setHolding(false);
    pointerRef.current = null;
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    heldOffRef.current = false;
    if (e.button !== 0 || !on) return;
    pointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    startHold();
  };

  const onPointerEnd = (e: PointerEvent<HTMLButtonElement>) => {
    if (pointerRef.current === e.pointerId) cancelHold();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!isHoldKey(e.key)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (on) startHold();
    else commit(true);
  };

  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (isHoldKey(e.key)) cancelHold();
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
          data-holding={holding ? "" : undefined}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={cancelHold}
          onClick={(e) => {
            if (e.detail === 0 || heldOffRef.current) {
              heldOffRef.current = false;
              return;
            }
            if (!on) commit(true);
          }}
        >
          <span className="wm-box" aria-hidden="true">
            <span className="wm-ring-half wm-ring-r">
              <span className="wm-ring-fill" />
            </span>
            <span className="wm-ring-half wm-ring-l">
              <span className="wm-ring-fill" />
            </span>
            <Check className="wm-check" strokeWidth={2.5} />
          </span>
          <span className="wm-label">
            Shot on <span className="wm-brand">REAPER</span>
          </span>
          <span className="wm-state tnum">{holding ? "Hold…" : on ? "On" : "Off"}</span>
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
