import { describe, expect, test } from "bun:test";
import { buildSubtitles } from "../src/lib/subtitles";
import type { CaptionCue, VideoTrimRange } from "../src/lib/types";

const cue = (id: string, start_ms: number, end_ms: number, text: string): CaptionCue => ({
  id,
  start_ms,
  end_ms,
  text,
  words: [],
});

describe("subtitle export matches reaper-core", () => {
  test("maps cues through cuts and speed ramps", () => {
    const trim: VideoTrimRange = {
      start_ms: 1_000,
      end_ms: 10_000,
      cuts: [[3_000, 4_000]],
      speed: 1,
      speed_ramps: [{ id: "r1", start_ms: 4_000, end_ms: 8_000, speed: 2 }],
    };
    const cues = [
      cue("c1", 1_500, 2_500, "Hello world"),
      cue("c-cut", 3_100, 3_900, "Removed pause"),
      cue("c2", 4_000, 6_000, "Fast section"),
    ];
    const srt = buildSubtitles(cues, trim, "srt");
    expect(srt).toContain("1\n00:00:00,500 --> 00:00:01,500\nHello world\n");
    expect(srt).not.toContain("Removed pause");
    expect(srt).toContain("2\n00:00:02,000 --> 00:00:03,000\nFast section\n");
    const vtt = buildSubtitles(cues, trim, "vtt");
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vtt).toContain("00:00:00.500 --> 00:00:01.500\nHello world\n");
  });

  test("keeps cues parseable, ordered and escaped", () => {
    const trim: VideoTrimRange = { start_ms: 0, end_ms: 10_000, cuts: [] };
    const cues = [
      cue("late", 5_000, 6_000, "Second <b>&</b>"),
      cue("early", 1_000, 2_000, "First\r\n\n\n  line two  "),
      cue("arrow", 3_000, 4_000, "a --> b"),
      cue("blank", 7_000, 8_000, " \n "),
      cue("zero", 8_000, 8_000, "zero length"),
    ];
    const srt = buildSubtitles(cues, trim, "srt");
    expect(srt.startsWith("1\n00:00:01,000 --> 00:00:02,000\nFirst\nline two\n\n2\n")).toBe(true);
    expect(srt).toContain("2\n00:00:03,000 --> 00:00:04,000\na -> b\n\n");
    expect(srt).toContain("3\n00:00:05,000 --> 00:00:06,000\nSecond <b>&</b>\n\n");
    expect(srt).not.toContain("zero length");
    expect(srt.split(" --> ").length - 1).toBe(3);
    const vtt = buildSubtitles(cues, trim, "vtt");
    expect(vtt).toContain("Second &lt;b&gt;&amp;&lt;/b&gt;\n");
    expect(vtt).not.toContain("\n\n\n");
  });

  test("drops cues inside cuts and clips cues spanning them", () => {
    const trim: VideoTrimRange = { start_ms: 0, end_ms: 10_000, cuts: [[2_000, 4_000]] };
    const srt = buildSubtitles(
      [cue("inside", 2_200, 3_800, "gone"), cue("span", 1_500, 4_500, "spans the cut")],
      trim,
      "srt",
    );
    expect(srt).toBe("1\n00:00:01,500 --> 00:00:02,500\nspans the cut\n\n");
    expect(buildSubtitles([], trim, "srt")).toBe("");
    expect(buildSubtitles([], trim, "vtt")).toBe("WEBVTT\n\n");
  });
});
