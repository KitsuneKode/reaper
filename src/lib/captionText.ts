import type { CaptionCue, CaptionWord } from "./types";

const MIN_WORD_MS = 60;

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function spread(words: readonly string[], start: number, end: number): CaptionWord[] {
  const dur = Math.max(0, end - start);
  return words.map((word, i) => ({
    word,
    start_ms: Math.round(start + (i / words.length) * dur),
    end_ms: Math.round(start + ((i + 1) / words.length) * dur),
  }));
}

/**
 * The word timings for a cue whose text changed. A spelling fix (same number of words)
 * keeps every timestamp. Inserted or removed words are timed inside the stretch they
 * replaced, so the words around them keep their karaoke timing.
 */
export function retimeCueText(cue: CaptionCue, text: string): CaptionWord[] {
  const next = splitWords(text);
  const old = cue.words ?? [];
  if (old.length === 0) return spread(next, cue.start_ms, Math.max(cue.start_ms + 120, cue.end_ms));
  if (next.length === old.length) return old.map((w, i) => ({ ...w, word: next[i] ?? w.word }));

  let head = 0;
  while (head < old.length && head < next.length && old[head]?.word === next[head]) head++;
  let tail = 0;
  while (
    tail < old.length - head &&
    tail < next.length - head &&
    old[old.length - 1 - tail]?.word === next[next.length - 1 - tail]
  ) {
    tail++;
  }
  const kept = old.slice(0, head);
  const after = old.slice(old.length - tail);
  const inserted = next.slice(head, next.length - tail);
  let start = old[head - 1]?.end_ms ?? cue.start_ms;
  const end = after[0]?.start_ms ?? cue.end_ms;
  const gapStart = old[head]?.start_ms;
  if (gapStart !== undefined && gapStart < end) start = Math.min(start, gapStart);

  if (inserted.length > 0 && end - start < MIN_WORD_MS * inserted.length) {
    const prev = kept.pop();
    if (prev) {
      return [...kept, ...spread([prev.word, ...inserted], prev.start_ms, end), ...after];
    }
  }
  return [...kept, ...spread(inserted, start, end), ...after];
}
