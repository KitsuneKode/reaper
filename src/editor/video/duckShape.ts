import type { AudioMixConfig } from "../../lib/types";

/** The ranges the Studio offers; the mixer clamps to the same ones. */
export const DUCK_DEPTH_DB = { min: -24, max: -3 } as const;
export const DUCK_ATTACK_MS = { min: 20, max: 400 } as const;
export const DUCK_RELEASE_MS = { min: 100, max: 2000 } as const;

export interface DuckShape {
  depthDb: number;
  attackMs: number;
  releaseMs: number;
}

/** What the mixer used before these were settings, and still uses when they're unset. */
export const DEFAULT_DUCK: DuckShape = { depthDb: -12, attackMs: 150, releaseMs: 600 };

const clamp = (v: number | undefined, r: { min: number; max: number }, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, v)) : fallback;

export function duckShape(mix: AudioMixConfig): DuckShape {
  return {
    depthDb: clamp(mix.duck_depth_db, DUCK_DEPTH_DB, DEFAULT_DUCK.depthDb),
    attackMs: clamp(mix.duck_attack_ms, DUCK_ATTACK_MS, DEFAULT_DUCK.attackMs),
    releaseMs: clamp(mix.duck_release_ms, DUCK_RELEASE_MS, DEFAULT_DUCK.releaseMs),
  };
}

/** The window the sketch shows, and where speech starts and stops in it. */
export const SKETCH_MS = 3000;
export const SPEECH_MS: readonly [number, number] = [300, 1500];
const STEP_MS = 10;

/**
 * The music's gain in dB through one stretch of speech, sampled every 10 ms with the same
 * one-pole attack and release the mixer runs per sample.
 */
export function duckResponse(shape: DuckShape): { ms: number; db: number }[] {
  const floor = 10 ** (shape.depthDb / 20);
  const atk = Math.exp(-STEP_MS / shape.attackMs);
  const rel = Math.exp(-STEP_MS / shape.releaseMs);
  let gain = 1;
  const out: { ms: number; db: number }[] = [];
  for (let ms = 0; ms <= SKETCH_MS; ms += STEP_MS) {
    out.push({ ms, db: 20 * Math.log10(gain) });
    const talking = ms >= SPEECH_MS[0] && ms < SPEECH_MS[1];
    const target = talking ? floor : 1;
    const c = target < gain ? atk : rel;
    gain = c * gain + (1 - c) * target;
  }
  return out;
}

/** An SVG path of {@link duckResponse}, 0 dB at the top and `floorDb` at the bottom. */
export function duckPath(shape: DuckShape, w: number, h: number, floorDb = DUCK_DEPTH_DB.min) {
  const pad = 2;
  const y = (db: number) => pad + (db / floorDb) * (h - pad * 2);
  const pts = duckResponse(shape).map(
    (p, i) => `${i === 0 ? "M" : "L"}${((p.ms / SKETCH_MS) * w).toFixed(1)} ${y(p.db).toFixed(1)}`,
  );
  return pts.join(" ");
}

/** A level with a real minus sign, to a tenth unless `digits` says otherwise. */
export function formatLevel(v: number, unit: string, digits = 1): string {
  const n = Math.abs(v).toFixed(digits);
  return `${v < 0 && Number(n) !== 0 ? "−" : ""}${n} ${unit}`;
}
