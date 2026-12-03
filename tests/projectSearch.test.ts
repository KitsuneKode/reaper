import { describe, expect, test } from "bun:test";
import { matchTier, PROJECT_RESULT_LIMIT, rankProjects } from "../src/lib/projectSearch";

const takes = Array.from({ length: 1_200 }, (_, i) => ({ title: `Take ${i}` }));

describe("palette project search", () => {
  test("an exact title wins over every take that merely starts with it", () => {
    const hits = rankProjects(takes, "Take 1199");
    expect(hits[0]?.title).toBe("Take 1199");
    expect(hits).toHaveLength(1);
    expect(rankProjects(takes, "take 11")[0]?.title).toBe("Take 11");
  });

  test("searches the whole catalog, not the first 40, and shows at most 40", () => {
    expect(rankProjects(takes, "Take 1")).toHaveLength(PROJECT_RESULT_LIMIT);
    expect(rankProjects(takes, "Take 1150").map((p) => p.title)).toEqual(["Take 1150"]);
  });

  test("ranks exact, then prefix, then a word, then inside, then fuzzy", () => {
    expect(matchTier("Launch walkthrough", "launch walkthrough")).toBe("exact");
    expect(matchTier("Launch walkthrough", "laun")).toBe("prefix");
    expect(matchTier("Launch walkthrough", "walk")).toBe("word");
    expect(matchTier("Launch walkthrough", "through")).toBe("contains");
    expect(matchTier("Launch walkthrough", "lwt")).toBe("fuzzy");
    expect(matchTier("Launch walkthrough", "zzz")).toBeNull();
    const ranked = rankProjects(
      [
        { title: "A walkthrough" },
        { title: "Walk" },
        { title: "Sidewalk" },
        { title: "Walkthrough" },
      ],
      "walk",
    );
    expect(ranked.map((p) => p.title)).toEqual([
      "Walk",
      "Walkthrough",
      "A walkthrough",
      "Sidewalk",
    ]);
  });

  test("accents and spacing don't hide a title", () => {
    expect(matchTier("Café  demo", "cafe demo")).toBe("exact");
    expect(matchTier("", "untitled")).toBe("exact");
  });
});
