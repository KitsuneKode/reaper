import { SegmentedControl, SliderField } from "../../../components/fields";
import { cn } from "@/lib/utils";
import type { AudioMixConfig, MixLoudness } from "../../../lib/types";
import {
  DUCK_ATTACK_MS,
  DUCK_DEPTH_DB,
  DUCK_RELEASE_MS,
  duckPath,
  duckShape,
  SKETCH_MS,
  SPEECH_MS,
} from "../duckShape";
import type { MixMonitor } from "./InspectorGroup";

const SKETCH_W = 240;
const SKETCH_H = 40;
const PEAK_CEILING_DBTP = -1;

/** A level with a real minus sign, to a tenth unless `digits` says otherwise. */
export function formatLevel(v: number, unit: string, digits = 1): string {
  const n = Math.abs(v).toFixed(digits);
  return `${v < 0 && Number(n) !== 0 ? "−" : ""}${n} ${unit}`;
}

const formatMs = (v: number) => `${Math.round(v)} ms`;

function DuckSketch({ path }: { path: string }) {
  const left = (SPEECH_MS[0] / SKETCH_MS) * 100;
  const width = ((SPEECH_MS[1] - SPEECH_MS[0]) / SKETCH_MS) * 100;
  return (
    <div className="relative h-10 overflow-hidden rounded-md bg-well inset-ring inset-ring-line">
      <div
        className="absolute inset-y-0 bg-primary-soft"
        style={{ left: `${left}%`, width: `${width}%` }}
      />
      <svg
        viewBox={`0 0 ${SKETCH_W} ${SKETCH_H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full text-primary"
        aria-hidden="true"
      >
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

/** Depth, attack and release of auto-duck, with the music's level through one sentence. */
export function DuckControls({
  mix,
  onChange,
}: {
  mix: AudioMixConfig;
  onChange: (patch: Partial<AudioMixConfig>) => void;
}) {
  const shape = duckShape(mix);
  return (
    <div className="flex flex-col gap-3">
      <DuckSketch path={duckPath(shape, SKETCH_W, SKETCH_H)} />
      <SliderField
        label="Duck depth"
        min={DUCK_DEPTH_DB.min}
        max={DUCK_DEPTH_DB.max}
        step={1}
        value={shape.depthDb}
        onChange={(v) => onChange({ duck_depth_db: v })}
        format={(v) => formatLevel(v, "dB", 0)}
      />
      <SliderField
        label="Attack"
        min={DUCK_ATTACK_MS.min}
        max={DUCK_ATTACK_MS.max}
        step={10}
        value={shape.attackMs}
        onChange={(v) => onChange({ duck_attack_ms: v })}
        format={formatMs}
      />
      <SliderField
        label="Release"
        min={DUCK_RELEASE_MS.min}
        max={DUCK_RELEASE_MS.max}
        step={50}
        value={shape.releaseMs}
        onChange={(v) => onChange({ duck_release_ms: v })}
        format={formatMs}
      />
    </div>
  );
}

function Meter({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md bg-well px-2.5 py-1.5 inset-ring inset-ring-line">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={cn("mono tnum text-sm text-ink-1", warn && "text-danger-ink")}>{value}</dd>
    </div>
  );
}

const MONITOR_OPTIONS = [
  { value: "mastered", label: "Mastered", hint: "Hear the studio mix" },
  { value: "raw", label: "Raw", hint: "Hear the recording as captured" },
] as const;

/** What the last mix measured, and which of it and the recording the preview plays. */
export function MixReadout({
  loudness,
  monitor,
}: {
  loudness: MixLoudness | null;
  monitor: MixMonitor;
}) {
  if (!monitor.mastered) return null;
  const peak = loudness?.true_peak_dbtp;
  return (
    <>
      {loudness && (
        <dl className="grid grid-cols-2 gap-1.5">
          <Meter label="Loudness" value={formatLevel(loudness.integrated_lufs, "LUFS")} />
          <Meter
            label="True peak"
            value={typeof peak === "number" ? formatLevel(peak, "dBTP") : "—"}
            warn={typeof peak === "number" && peak > PEAK_CEILING_DBTP}
          />
        </dl>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="sfield-label">Preview plays</span>
        <SegmentedControl
          label="Preview plays"
          size="xs"
          value={monitor.raw ? "raw" : "mastered"}
          options={MONITOR_OPTIONS}
          onChange={(v) => monitor.setRaw(v === "raw")}
        />
      </div>
    </>
  );
}
