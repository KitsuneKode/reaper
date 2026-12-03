import { describe, expect, test } from "bun:test";
import { resolveTheme } from "../src/hooks/useAppearance";

describe("theme", () => {
  test("a pinned theme wins over the desktop and the system", () => {
    expect(resolveTheme("light", "dark", true)).toBe("light");
    expect(resolveTheme("dark", "light", false)).toBe("dark");
  });

  test("Auto follows the desktop first, then the system", () => {
    expect(resolveTheme("auto", "light", true)).toBe("light");
    expect(resolveTheme("auto", "dark", false)).toBe("dark");
    expect(resolveTheme("auto", null, true)).toBe("dark");
    expect(resolveTheme("auto", null, false)).toBe("light");
  });
});
