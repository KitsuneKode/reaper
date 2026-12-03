import { sourceToOutputMs } from "./spring";
import type { CaptionCue, VideoTrimRange } from "./types";

export type SubtitleFormat = "srt" | "vtt";

function cueText(raw: string): string {
  return raw
    .replaceAll("\r", "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .replaceAll("-->", "->");
}

function stamp(ms: number, sep: "," | "."): string {
  const totalS = Math.floor(ms / 1000);
  const h = String(Math.floor(totalS / 3600)).padStart(2, "0");
  const m = String(Math.floor((totalS % 3600) / 60)).padStart(2, "0");
  const s = String(totalS % 60).padStart(2, "0");
  return `${h}:${m}:${s}${sep}${String(ms % 1000).padStart(3, "0")}`;
}

function escapeVtt(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function subtitleEntries(
  cues: readonly CaptionCue[],
  trim: VideoTrimRange,
): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const cue of cues) {
    const text = cueText(cue.text);
    if (!text || cue.end_ms <= cue.start_ms) continue;
    const start = Math.round(sourceToOutputMs(cue.start_ms, trim));
    const end = Math.round(sourceToOutputMs(cue.end_ms, trim));
    if (end > start) out.push({ start, end, text });
  }
  return out.toSorted((a, b) => a.start - b.start || a.end - b.end);
}

export function buildSubtitles(
  cues: readonly CaptionCue[],
  trim: VideoTrimRange,
  format: SubtitleFormat,
): string {
  const entries = subtitleEntries(cues, trim);
  if (format === "srt") {
    return entries
      .map((e, idx) => `${idx + 1}\n${stamp(e.start, ",")} --> ${stamp(e.end, ",")}\n${e.text}\n\n`)
      .join("");
  }
  return `WEBVTT\n\n${entries
    .map((e) => `${stamp(e.start, ".")} --> ${stamp(e.end, ".")}\n${escapeVtt(e.text)}\n\n`)
    .join("")}`;
}
