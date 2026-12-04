import { describe, expect, test } from "bun:test";
import golden from "./fixtures/redaction-golden.json";
import {
  activeAt,
  cellEdge,
  cellsOver,
  gridOf,
  pixelsOf,
  redactionsOf,
} from "../src/editor/video/redactions";
import type { VideoAnnotation } from "../src/lib/types";

const marks = golden.marks as unknown as VideoAnnotation[];
const round = (v: number) => Math.round(v * 1e6) / 1e6;

describe("redactions agree with the renderers", () => {
  test("spans, boxes, styles and order match reaper-core", () => {
    for (const c of golden.cases) {
      const got = redactionsOf({ annotations: marks, fps: c.fps }).map((r) => ({
        id: r.id,
        rect: r.rect,
        style: r.style,
        fromMs: round(r.fromMs),
        toMs: round(r.toMs),
        monitor: r.monitor,
      }));
      expect(got).toEqual(c.redactions);
    }
  });

  test("grids, pixels and cells match at every size", () => {
    const one = redactionsOf({ annotations: [marks[1]!], fps: 30 })[0]!;
    for (const s of golden.sizes) {
      const [w, h] = s.size as [number, number];
      const px = pixelsOf(one, w, h);
      expect(px).toEqual(s.pixels as [number, number, number, number]);
      const [pc, pr] = gridOf("pixelate", w, h);
      expect([pc, pr]).toEqual(s.pixelate);
      expect(gridOf("blur", w, h)).toEqual(s.blur as [number, number]);
      expect([...cellsOver(px[0], px[2], pc, w, 0)]).toEqual(s.cellsX);
      expect([...cellsOver(px[0], px[2], gridOf("blur", w, h)[0], w, 1)]).toEqual(s.cellsXBlur);
      const edges = [];
      for (let k = 0; k <= pc; k += 7) edges.push(cellEdge(k, pc, w));
      expect(edges).toEqual(s.edges);
    }
  });

  test("a monitor's redaction covers only its own picture", () => {
    const list = redactionsOf({ annotations: marks, fps: 30 });
    const ids = (monitor: string | null) => activeAt(list, 2200, monitor).map((r) => r.id);
    expect(ids("DP-3")).toEqual(["m"]);
    expect(ids("eDP-1")).toEqual([]);
    expect(ids(null)).toEqual(["m"]);
  });
});
