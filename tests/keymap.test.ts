import { describe, expect, test } from "bun:test";
import { COMMANDS, VIDEO_BINDINGS } from "../src/editor/video/bindings";
import { KEYMAP } from "../src/lib/keymap";

const KEY_NAMES: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
};

const keyOf = (code: string) => {
  const plain = code.replace(/^Shift\+/, "");
  return KEY_NAMES[plain] ?? plain.replace(/^Key/, "");
};

describe("the shortcuts sheet", () => {
  test("is the editor's own binding table", () => {
    for (const title of ["Playback", "Editing"]) {
      const section = KEYMAP.find((s) => s.title === title);
      const bound = VIDEO_BINDINGS.filter((b) => b.section === title);
      expect(section?.items).toEqual(bound.map(({ keys, label }) => ({ keys, label })));
    }
  });

  test("every command is listed under the keys that run it", () => {
    for (const binding of VIDEO_BINDINGS) {
      for (const code of Object.keys(binding.commands ?? {})) {
        expect(binding.keys).toContain(keyOf(code));
        if (code.startsWith("Shift+")) expect(binding.keys).toContain("Shift");
      }
    }
    expect(Object.keys(COMMANDS).length).toBeGreaterThan(10);
  });

  test("V records a voice-over", () => {
    const editing = KEYMAP.find((s) => s.title === "Editing");
    expect(editing?.items.find((i) => i.keys.join() === "V")?.label).toMatch(/voice-over/);
  });
});
