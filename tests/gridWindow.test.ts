import { describe, expect, test } from "bun:test";
import { GRID_WINDOW_MIN, gridSlice } from "../src/hooks/useGridWindow";

describe("library grid window", () => {
  test("mounts the visible rows plus two either side", () => {
    const s = gridSlice(1_200, 3, 247, 5_000, 700);
    expect(s.start).toBe((20 - 2) * 3);
    expect(s.end).toBe((Math.ceil(5_700 / 247) + 2) * 3);
    expect(s.padTop).toBe(18 * 247);
    expect(s.padTop + ((s.end - s.start) / 3) * 247 + s.padBottom).toBe(400 * 247);
  });

  test("clamps at both ends and never goes past the last card", () => {
    expect(gridSlice(1_200, 3, 247, -500, 700)).toMatchObject({ start: 0, padTop: 0 });
    const end = gridSlice(1_201, 3, 247, 10_000_000, 700);
    expect(end.end).toBe(1_201);
    expect(end.padBottom).toBe(0);
  });

  test("windows only past the threshold", () => {
    expect(GRID_WINDOW_MIN).toBe(200);
  });
});
