import type { VoiceOverClip } from "../../lib/types";

export const COUNT_IN = 3;
export const MIN_TAKE_MS = 400;

export function voiceOverCursor(
  clip: Pick<VoiceOverClip, "start_ms" | "duration_ms">,
  playheadMs: number,
): number | null {
  const offset = playheadMs - clip.start_ms;
  if (offset < 0 || offset >= Math.max(0, clip.duration_ms)) return null;
  return offset / 1000;
}

export function addTake(
  clips: VoiceOverClip[] | undefined,
  take: Omit<VoiceOverClip, "gain">,
): VoiceOverClip[] {
  return [...(clips ?? []), { ...take, gain: 1 }].toSorted((a, b) => a.start_ms - b.start_ms);
}

export function removeTake(clips: VoiceOverClip[] | undefined, id: string): VoiceOverClip[] {
  return (clips ?? []).filter((c) => c.id !== id);
}

export function levelFromSamples(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const v of samples) sum += v * v;
  const rms = Math.sqrt(sum / samples.length);
  return Math.min(1, rms * 4);
}

export function takeLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 100) / 10);
  return s < 60
    ? `${s.toFixed(1)}s`
    : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}
