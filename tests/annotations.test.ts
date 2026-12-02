import { describe, expect, test } from "bun:test";
import {
  croppedTransform,
  inkOn,
  rectOf,
  redactStyleOf,
  shotGeometry,
} from "../src/editor/annotations";

describe("screenshot annotations & crop transform", () => {
  test("croppedTransform clamps zoom and pan deterministically", () => {
    const id = croppedTransform(1440, 900, 1, 0, 0);
    expect(id.zoom).toBe(1);
    expect(id.tx).toBe(720);
    expect(id.ty).toBe(450);

    const zoomed = croppedTransform(1440, 900, 3.8, 0.9, -0.9);
    expect(zoomed.zoom).toBe(2.5);
    expect(zoomed.tx).toBeCloseTo(720 + 0.5 * 1440 * 1.5, 5);
    expect(zoomed.ty).toBeCloseTo(450 - 0.5 * 900 * 1.5, 5);
  });

  test("shotGeometry and rectOf stay aligned for redaction bounds", () => {
    const geo = shotGeometry({
      width: 1440,
      height: 900,
      frame: {
        padding: 96,
        radius: 14,
        shadow: 0.55,
        inset: 0,
        aspect: "auto",
        browser_bar: false,
      },
    });
    expect(geo.outW).toBe(1632);
    expect(geo.outH).toBe(1092);

    const r = rectOf(
      {
        id: "b1",
        kind: "blur",
        x1: 0.8,
        y1: 0.4,
        x2: 0.6,
        y2: 0.2,
        color: "#000000",
        stroke_width: 4,
      },
      geo.W,
      geo.H,
    );
    expect(r.x).toBeCloseTo(864, 4);
    expect(r.y).toBeCloseTo(180, 4);
    expect(r.w).toBeCloseTo(288, 4);
    expect(r.h).toBeCloseTo(180, 4);
    expect(
      redactStyleOf({
        id: "b1",
        kind: "blur",
        x1: 0,
        y1: 0,
        x2: 1,
        y2: 1,
        color: "#000000",
        stroke_width: 4,
      }),
    ).toBe("pixelate");
    expect(inkOn("#FFFFFF")).toBe("#0A0A0A");
    expect(inkOn("#09090B")).toBe("#FFFFFF");
  });
});
