import { describe, expect, test } from "bun:test";
import { retimeCueText } from "../src/lib/captionText";
import type { CaptionCue } from "../src/lib/types";

const cue: CaptionCue = {
  id: "c",
  start_ms: 400,
  end_ms: 2_400,
  text: "Reaper rendrs ten-bit demos",
  words: [
    { word: "Reaper", start_ms: 400, end_ms: 900 },
    { word: "rendrs", start_ms: 900, end_ms: 1_500 },
    { word: "ten-bit", start_ms: 1_600, end_ms: 2_000 },
    { word: "demos", start_ms: 2_000, end_ms: 2_400 },
  ],
};

describe("editing caption text", () => {
  test("a spelling fix keeps every word's timing", () => {
    const words = retimeCueText(cue, "Reaper renders ten-bit demos");
    expect(words.map((w) => w.word)).toEqual(["Reaper", "renders", "ten-bit", "demos"]);
    expect(words.map((w) => [w.start_ms, w.end_ms])).toEqual(
      (cue.words ?? []).map((w) => [w.start_ms, w.end_ms]),
    );
  });

  test("an inserted word is timed inside the stretch it joins; the rest keep theirs", () => {
    const words = retimeCueText(cue, "Reaper renders crisp ten-bit demos");
    expect(words.map((w) => w.word)).toEqual(["Reaper", "renders", "crisp", "ten-bit", "demos"]);
    expect(words[0]).toEqual({ word: "Reaper", start_ms: 400, end_ms: 900 });
    expect(words.slice(3)).toEqual((cue.words ?? []).slice(2));
    expect(words[1]?.start_ms).toBe(900);
    expect(words[2]?.end_ms).toBe(1_600);
  });

  test("a removed word leaves its neighbours where they were", () => {
    const words = retimeCueText(cue, "Reaper ten-bit demos");
    expect(words).toEqual([
      { word: "Reaper", start_ms: 400, end_ms: 900 },
      { word: "ten-bit", start_ms: 1_600, end_ms: 2_000 },
      { word: "demos", start_ms: 2_000, end_ms: 2_400 },
    ]);
  });

  test("a word squeezed into no room shares the word before it", () => {
    const words = retimeCueText(cue, "Reaper rendrs ten-bit HDR demos");
    expect(words.map((w) => w.word)).toEqual(["Reaper", "rendrs", "ten-bit", "HDR", "demos"]);
    expect(words[2]?.start_ms).toBe(1_600);
    expect(words[3]?.end_ms).toBe(2_000);
    expect(words.at(-1)).toEqual({ word: "demos", start_ms: 2_000, end_ms: 2_400 });
  });

  test("a cue with no word timings spreads the words across it", () => {
    const words = retimeCueText({ ...cue, words: [] }, "one two");
    expect(words).toEqual([
      { word: "one", start_ms: 400, end_ms: 1_400 },
      { word: "two", start_ms: 1_400, end_ms: 2_400 },
    ]);
  });
});
