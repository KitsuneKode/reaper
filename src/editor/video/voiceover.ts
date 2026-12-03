import type { VoiceOverClip } from "../../lib/types";

export const COUNT_IN = 3;
export const MIN_TAKE_MS = 400;

export function takeLanes(
  clips: Pick<VoiceOverClip, "id" | "start_ms" | "duration_ms">[],
): Map<string, 0 | 1> {
  const lanes = new Map<string, 0 | 1>();
  const ends: [number, number] = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const c of clips.toSorted((a, b) => a.start_ms - b.start_ms)) {
    const lane: 0 | 1 = c.start_ms >= ends[0] ? 0 : 1;
    lanes.set(c.id, lane);
    ends[lane] = Math.max(ends[lane], c.start_ms + c.duration_ms);
  }
  return lanes;
}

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

export function overlaps(
  a: Pick<VoiceOverClip, "start_ms" | "duration_ms">,
  b: Pick<VoiceOverClip, "start_ms" | "duration_ms">,
): boolean {
  return a.start_ms < b.start_ms + b.duration_ms && b.start_ms < a.start_ms + a.duration_ms;
}

export function withTake(
  clips: VoiceOverClip[] | undefined,
  take: Omit<VoiceOverClip, "gain">,
): { clips: VoiceOverClip[]; replaced: number } {
  const kept = (clips ?? []).filter((c) => !overlaps(c, take));
  return { clips: addTake(kept, take), replaced: (clips?.length ?? 0) - kept.length };
}
