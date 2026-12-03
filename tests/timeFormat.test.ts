import { describe, expect, test } from "bun:test";
import { formatDuration } from "../src/lib/spring";
import { relativeTime } from "../src/lib/time";

describe("durations and dates", () => {
  test("durations past an hour use h:mm:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(999)).toBe("0:01");
    expect(formatDuration(65_000)).toBe("1:05");
    expect(formatDuration(2 * 3_600_000 + 3 * 60_000 + 45_000)).toBe("2:03:45");
    expect(formatDuration(Number.NaN)).toBe("0:00");
  });

  test("older dates keep their year", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    expect(relativeTime("2023-12-04T10:00:00Z", now)).toContain("2023");
    expect(relativeTime("2026-11-04T10:00:00Z", now)).not.toContain("2026");
    expect(relativeTime("not a date", now)).toBe("");
  });
});
