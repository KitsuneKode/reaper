import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { KEYMAP } from "../src/lib/keymap";
import { TOURS } from "../src/lib/tours";

async function sourceText(): Promise<string> {
  let all = "";
  for await (const f of new Glob("src/**/*.tsx").scan(".")) all += await Bun.file(f).text();
  return all;
}

describe("tours and shortcuts", () => {
  test("every tour step points at a real data-tour target", async () => {
    const src = await sourceText();
    for (const steps of Object.values(TOURS)) {
      for (const s of steps) {
        if (s.target) expect(src).toContain(`data-tour="${s.target}"`);
      }
    }
  });

  test("every shortcut has keys and a label, with no duplicate labels per section", () => {
    for (const section of KEYMAP) {
      const labels = section.items.map((i) => i.label);
      expect(new Set(labels).size).toBe(labels.length);
      for (const item of section.items) {
        expect(item.keys.length).toBeGreaterThan(0);
        expect(item.label.length).toBeGreaterThan(0);
      }
    }
  });
});
