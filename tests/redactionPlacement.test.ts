import { describe, expect, test } from "bun:test";
import { outputGeometry, pictureSceneAt } from "../src/editor/composite";
import {
  dragRect,
  fromStage,
  markCutAway,
  newRedaction,
  newSpanAt,
  placementAt,
  rectOf,
  stageCorners,
  toStage,
  visibleRect,
} from "../src/editor/video/redactionPlacement";
import { createDemoVideoProject } from "../src/lib/presets";
import type { VideoProject } from "../src/lib/types";

function take(over: Partial<VideoProject> = {}): VideoProject {
  return {
    ...createDemoVideoProject(),
    demo_mode: false,
    telemetry: null,
    zooms: [],
    transition: "cut",
    trim: { start_ms: 0, end_ms: 12_000, cuts: [], speed: 1 },
    ...over,
  } as VideoProject;
}

const ZOOM = {
  id: "z",
  start_ms: 2000,
  end_ms: 6000,
  target_x: 0.7,
  target_y: 0.3,
  scale: 2,
  easing: "smooth" as const,
};

describe("placement on the stage", () => {
  test("with no camera move the recorded picture fills the frame", () => {
    const p = take();
    const geo = outputGeometry(p);
    const pl = placementAt(p, 1000, geo);
    expect(pl.rect.map((v) => Math.round(v))).toEqual(
      [geo.frameX, geo.frameY, geo.frameW, geo.frameH].map((v) => Math.round(v)),
    );
    expect(visibleRect(pl, geo).map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 1, 1]);
  });

  test("a stage point and its source point round-trip through zoom and tilt", () => {
    const p = take({ zooms: [ZOOM], frame: { ...take().frame, tilt: 0.8 } });
    const geo = outputGeometry(p);
    for (const t of [0, 3500, 5900]) {
      const pl = placementAt(p, t, geo);
      expect(pl.tilt).not.toBeNull();
      for (const [u, v] of [
        [0.1, 0.2],
        [0.7, 0.3],
        [0.95, 0.9],
      ] as const) {
        const s = toStage(pl, u, v);
        const back = fromStage(pl, s.x, s.y);
        expect(back.u).toBeCloseTo(u, 9);
        expect(back.v).toBeCloseTo(v, 9);
      }
    }
  });

  test("mid-zoom, the camera's focus sits at the frame centre and half the picture shows", () => {
    const p = take({ zooms: [ZOOM] });
    const geo = outputGeometry(p);
    const scene = pictureSceneAt(p, 4000, geo);
    expect(scene.scale).toBeCloseTo(2, 2);
    const pl = placementAt(p, 4000, geo, scene);
    const u = (scene.focusX + scene.u0 * scene.fullW) / scene.fullW;
    const v = (scene.focusY + scene.v0 * scene.fullH) / scene.fullH;
    const c = toStage(pl, u, v);
    expect(c.x).toBeCloseTo(geo.frameX + geo.frameW / 2, 6);
    expect(c.y).toBeCloseTo(geo.frameY + geo.frameH / 2, 6);
    const [x0, y0, x1, y1] = visibleRect(pl, geo);
    expect(x1 - x0).toBeCloseTo(0.5, 2);
    expect(y1 - y0).toBeCloseTo(0.5, 2);
  });

  test("a box's corners follow the tilt: sheared, not upright", () => {
    const p = take({ frame: { ...take().frame, tilt: 1 } });
    const geo = outputGeometry(p);
    const pl = placementAt(p, 0, geo);
    const [tl, , , bl] = stageCorners(pl, [0.2, 0.2, 0.6, 0.5]);
    expect(Math.abs(tl!.x - bl!.x)).toBeGreaterThan(1);
  });

  test("on a two-monitor take the box lands on the monitor in view, letterboxed", () => {
    const p = take({
      width: 4480,
      height: 1440,
      monitor_tracks: [
        { name: "DP-1", x: 0, y: 0, width: 2560, height: 1440, path: "/a.mp4" },
        { name: "HDMI-A-1", x: 2560, y: 0, width: 1920, height: 1080, path: "/b.mp4" },
      ],
      monitor_switches: [{ t_ms: 5000, from_monitor: "DP-1", to_monitor: "HDMI-A-1" }],
    } as Partial<VideoProject>);
    const geo = outputGeometry(p);
    const before = placementAt(p, 1000, geo);
    const after = placementAt(p, 8000, geo);
    expect(before.monitor).toBe("DP-1");
    expect(after.monitor).toBe("HDMI-A-1");
    expect(before.rect[2] / before.rect[3]).toBeCloseTo(2560 / 1440, 4);
    const mark = newRedaction(p, 8000, geo, "r1");
    expect(mark?.monitor).toBe("HDMI-A-1");
  });
});

describe("a new redaction", () => {
  const trim = {
    start_ms: 500,
    end_ms: 10_000,
    cuts: [[4000, 5000]] as [number, number][],
    speed: 1,
  };

  test("lasts 3 s, or stops at the next cut or the out point", () => {
    expect(newSpanAt(trim, 600)).toEqual([600, 3600]);
    expect(newSpanAt(trim, 2500)).toEqual([2500, 4000]);
    expect(newSpanAt(trim, 8000)).toEqual([8000, 10_000]);
    expect(newSpanAt(trim, 0)).toEqual([500, 3500]);
  });

  test("isn't placed inside a cut or in the last moment of the take", () => {
    expect(newSpanAt(trim, 4500)).toBeNull();
    expect(newSpanAt(trim, 9900)).toBeNull();
  });

  test("starts centred in the part of the picture in view, as a pixelate box", () => {
    const p = take({ zooms: [ZOOM] });
    const mark = newRedaction(p, 4000, outputGeometry(p), "r1");
    expect(mark).not.toBeNull();
    const [x0, y0, x1, y1] = rectOf(mark!);
    expect(mark!.redact_style).toBe("pixelate");
    expect(mark!.kind).toBe("blur");
    expect(mark!.anchor).toBe("screen");
    const pl = placementAt(p, 4000, outputGeometry(p));
    const [vx0, vy0, vx1, vy1] = visibleRect(pl, outputGeometry(p));
    expect((x0 + x1) / 2).toBeCloseTo((vx0 + vx1) / 2, 6);
    expect((y0 + y1) / 2).toBeCloseTo((vy0 + vy1) / 2, 6);
    expect(x1 - x0).toBeLessThan(vx1 - vx0);
  });
});

describe("dragging a box", () => {
  const r = [0.2, 0.2, 0.4, 0.3] as [number, number, number, number];

  test("moving keeps its size and stays inside the picture", () => {
    expect(dragRect(r, "move", 0.1, 0.1, 0.01, 0.01).map((v) => +v.toFixed(6))).toEqual([
      0.3, 0.3, 0.5, 0.4,
    ]);
    expect(dragRect(r, "move", 2, -2, 0.01, 0.01).map((v) => +v.toFixed(6))).toEqual([
      0.8, 0, 1, 0.1,
    ]);
  });

  test("an edge or corner never crosses the opposite side or leaves the picture", () => {
    expect(dragRect(r, "se", 0.1, 0.1, 0.01, 0.01).map((v) => +v.toFixed(6))).toEqual([
      0.2, 0.2, 0.5, 0.4,
    ]);
    expect(dragRect(r, "w", 0.5, 0, 0.01, 0.01).map((v) => +v.toFixed(6))).toEqual([
      0.39, 0.2, 0.4, 0.3,
    ]);
    expect(dragRect(r, "nw", -1, -1, 0.01, 0.01)).toEqual([0, 0, 0.4, 0.3]);
  });
});

test("a mark cut away entirely is flagged; one that survives anywhere isn't", () => {
  const trim = {
    start_ms: 1000,
    end_ms: 9000,
    cuts: [
      [2000, 3000],
      [3000, 4000],
    ] as [number, number][],
    speed: 1,
  };
  expect(markCutAway(trim, 0, 900)).toBe(true);
  expect(markCutAway(trim, 2100, 3900)).toBe(true);
  expect(markCutAway(trim, 9500, 9900)).toBe(true);
  expect(markCutAway(trim, 1500, 2500)).toBe(false);
  expect(markCutAway(trim, 3500, 4500)).toBe(false);
});
