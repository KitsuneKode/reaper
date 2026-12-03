import type { OutputGeometry } from "../composite";
import { safeZones } from "./formatInfo";

interface SafeAreaOverlayProps {
  geo: OutputGeometry;
  format: string | null | undefined;
  visible: boolean;
}

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

export function SafeAreaOverlay({ geo, format, visible }: SafeAreaOverlayProps) {
  const zones = safeZones(geo, format);
  if (zones.length === 0) return null;
  const { outW: w, outH: h, safe } = geo;
  return (
    <div className="safe-overlay" aria-hidden="true" data-hidden={visible ? undefined : ""}>
      {zones.map((z) => (
        <div
          key={z.key}
          className="safe-zone"
          style={{
            left: pct(z.left, w),
            top: pct(z.top, h),
            width: pct(z.width, w),
            height: pct(z.height, h),
          }}
        >
          <span className="safe-zone-label" data-side={z.key === "rail" ? "rail" : undefined}>
            {z.label}
          </span>
        </div>
      ))}
      <div
        className="safe-frame"
        style={{
          left: pct(safe.x, w),
          top: pct(safe.y, h),
          width: pct(safe.w, w),
          height: pct(safe.h, h),
        }}
      />
    </div>
  );
}
