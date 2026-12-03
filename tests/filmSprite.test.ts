import { describe, expect, test } from "bun:test";
import {
  spriteGrid,
  spriteTileAt,
  spriteTileRect,
  spriteTileStyle,
} from "../src/editor/video/media";

const sprite = { url: "s.jpg", cols: 10, count: 80, tileW: 160, tileH: 90, intervalMs: 500 };

describe("filmstrip sprite", () => {
  test("the grid matches the one the bridge makes", () => {
    expect(spriteGrid(1920, 1080, 40_000)).toEqual({
      cols: 10,
      rows: 8,
      count: 80,
      tile_w: 160,
      tile_h: 90,
      interval_ms: 500,
    });
    const long = spriteGrid(2560, 1440, 10 * 60 * 1000);
    expect([long.count, long.interval_ms]).toEqual([300, 2000]);
    expect(spriteGrid(1080, 1920, 300)).toMatchObject({ count: 1, cols: 1, rows: 1, tile_h: 284 });
    expect(spriteGrid(5000, 100, 1000).tile_h).toBe(32);
  });

  test("a time maps to the nearest tile, clamped to the strip", () => {
    expect(spriteTileAt(sprite, 0)).toBe(0);
    expect(spriteTileAt(sprite, 240)).toBe(0);
    expect(spriteTileAt(sprite, 260)).toBe(1);
    expect(spriteTileAt(sprite, 39_990)).toBe(79);
    expect(spriteTileAt(sprite, 99_000)).toBe(79);
    expect(spriteTileAt(sprite, -5)).toBe(0);
  });

  test("tile k sits at column k % cols and row k / cols", () => {
    expect(spriteTileRect(sprite, 0)).toEqual([0, 0, 160, 90]);
    expect(spriteTileRect(sprite, 23)).toEqual([480, 180, 160, 90]);
  });

  test("a tile covers its box without showing its neighbours", () => {
    const st = spriteTileStyle(sprite, 23, 92, 54);
    const s = Math.max(92 / 160, 54 / 90);
    expect(st.backgroundSize).toBe(`${1600 * s}px ${720 * s}px`);
    const [x, y] = st.backgroundPosition.split(" ").map((v) => Number.parseFloat(v));
    expect(x).toBeCloseTo((92 - 160 * s) / 2 - 480 * s, 6);
    expect(y).toBeCloseTo((54 - 90 * s) / 2 - 180 * s, 6);
    expect(160 * s).toBeGreaterThanOrEqual(92);
    expect(90 * s).toBeGreaterThanOrEqual(54);
  });
});
