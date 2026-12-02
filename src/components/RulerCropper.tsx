import { RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Hint } from "./hint";

export interface CropValue {
  zoom: number;
  x: number;
  y: number;
}

interface RulerCropperProps {
  value: CropValue;
  onChange: (next: CropValue) => void;
  shape?: "circle" | "squircle" | "rounded" | "rect";
  label?: string;
  disabled?: boolean;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 2.5;
const TICK_COUNT = 31;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function RulerCropper({
  value,
  onChange,
  shape = "squircle",
  label = "Framing",
  disabled = false,
}: RulerCropperProps) {
  const [dragging, setDragging] = useState(false);
  const panRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const dialRef = useRef<{ id: number; startX: number; origZoom: number } | null>(null);

  const zoom = clamp(value.zoom || 1, MIN_ZOOM, MAX_ZOOM);
  const x = clamp(value.x || 0, -0.5, 0.5);
  const y = clamp(value.y || 0, -0.5, 0.5);
  const isDefault = zoom <= 1.005 && Math.abs(x) < 0.005 && Math.abs(y) < 0.005;

  const progress = (zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM);
  const radius =
    shape === "circle"
      ? "999px"
      : shape === "squircle"
        ? "20px"
        : shape === "rounded"
          ? "12px"
          : "8px";

  const onStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, origX: x, origY: y };
    setDragging(true);
  };

  const onStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = (e.clientX - p.startX) / 96;
    const dy = (e.clientY - p.startY) / 96;
    onChange({
      zoom,
      x: Math.round(clamp(p.origX + dx, -0.5, 0.5) * 100) / 100,
      y: Math.round(clamp(p.origY + dy, -0.5, 0.5) * 100) / 100,
    });
  };

  const onStageUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current?.id === e.pointerId) {
      panRef.current = null;
      setDragging(false);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const delta = -e.deltaY * 0.0018;
    const nextZoom = Math.round(clamp(zoom + delta, MIN_ZOOM, MAX_ZOOM) * 100) / 100;
    onChange({ zoom: nextZoom, x, y });
  };

  const onDialDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dialRef.current = { id: e.pointerId, startX: e.clientX, origZoom: zoom };
  };

  const onDialMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dialRef.current;
    if (!d || d.id !== e.pointerId) return;
    const delta = (e.clientX - d.startX) / 110;
    const nextZoom = Math.round(clamp(d.origZoom + delta, MIN_ZOOM, MAX_ZOOM) * 100) / 100;
    onChange({ zoom: nextZoom, x, y });
  };

  const onDialUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dialRef.current?.id === e.pointerId) dialRef.current = null;
  };

  const onDialKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChange({ zoom: Math.round(clamp(zoom + 0.05, MIN_ZOOM, MAX_ZOOM) * 100) / 100, x, y });
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChange({ zoom: Math.round(clamp(zoom - 0.05, MIN_ZOOM, MAX_ZOOM) * 100) / 100, x, y });
    }
  };

  return (
    <div className="ruler-cropper" role="group" aria-label={label}>
      <div className="row" style={{ minHeight: 20 }}>
        <span className="text-xs ink-2">{label}</span>
        <div className="flex items-center gap-1.5">
          <span className="mono row-value w-10 text-right">{zoom.toFixed(2)}×</span>
          <Hint label="Reset framing">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Reset ${label.toLowerCase()}`}
              disabled={disabled || isDefault}
              onClick={() => onChange({ zoom: 1, x: 0, y: 0 })}
            >
              <RotateCcw strokeWidth={1.75} />
            </Button>
          </Hint>
        </div>
      </div>

      <div
        className={`crop-pad ${dragging ? "is-dragging" : ""}`}
        onPointerDown={onStageDown}
        onPointerMove={onStageMove}
        onPointerUp={onStageUp}
        onPointerCancel={onStageUp}
        onWheel={onWheel}
        role="application"
        aria-label={`${label} pan and zoom area`}
      >
        <div
          className="crop-mask"
          style={{
            width: shape === "rect" ? 96 : 64,
            height: 64,
            borderRadius: radius,
          }}
        >
          <div
            className={`crop-subject ${shape === "rect" ? "is-rect" : ""}`}
            style={{
              transform: `translate3d(${x * 36}px, ${y * 36}px, 0) scale(${zoom})`,
            }}
          />
          <span className="crop-guides" aria-hidden="true" />
        </div>
        <span className="crop-hint">Drag to move, scroll to zoom</span>
      </div>

      <div
        className="ruler-dial"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${label} zoom`}
        aria-valuemin={MIN_ZOOM}
        aria-valuemax={MAX_ZOOM}
        aria-valuenow={zoom}
        aria-valuetext={`${zoom.toFixed(2)}x`}
        onPointerDown={onDialDown}
        onPointerMove={onDialMove}
        onPointerUp={onDialUp}
        onPointerCancel={onDialUp}
        onKeyDown={onDialKey}
      >
        <div
          className="ruler-ticks"
          style={{ transform: `translate3d(${(0.5 - progress) * 96}px, 0, 0)` }}
          aria-hidden="true"
        >
          {Array.from({ length: TICK_COUNT }, (_, i) => {
            const major = i % 5 === 0;
            return <span key={i} className={`ruler-tick ${major ? "is-major" : ""}`} />;
          })}
        </div>
        <span className="ruler-needle" aria-hidden="true" />
      </div>
    </div>
  );
}
