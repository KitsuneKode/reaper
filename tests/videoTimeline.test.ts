import { describe, expect, test } from "bun:test";
import {
  aimViewportStyle,
  buildRuler,
  buildWave,
  clampRangeDrag,
  clampTimelineZoom,
  cutsTotalMs,
  detectQuietSpans,
  filmTiles,
  filmTileWidth,
  groupDenseRanges,
  isTrimDirty,
  nextSpeed,
  pctOf,
  peakIn,
  rulerLabel,
  silenceSummary,
  snapTargetsOf,
  tickStep,
  zoomToFit,
  timelineZoomLabel,
  trimmedDurationMs,
} from "../src/editor/video/timeline";
import { createDemoVideoProject } from "../src/lib/presets";
import type { VideoTrimRange } from "../src/lib/types";

const trim = (over: Partial<VideoTrimRange> = {}): VideoTrimRange => ({
  start_ms: 0,
  end_ms: 10_000,
  cuts: [],
  speed: 1,
  ...over,
});

describe("timeline ruler", () => {
  test("tick steps stay readable as the track narrows", () => {
    const wide = tickStep(10_000, 2000);
    const narrow = tickStep(10_000, 200);
    expect(wide.minor).toBeLessThan(narrow.minor);
    expect(wide.major % wide.minor).toBe(0);
    expect(tickStep(0, 0).minor).toBeGreaterThan(0);
  });

  test("ruler labels skip the very end and paths are non-empty", () => {
    const r = buildRuler(10_000, 1000);
    expect(r.majorD.length).toBeGreaterThan(0);
    expect(r.labels[0]).toBe(0);
    expect(r.labels.every((t) => t < 10_000 - 400)).toBe(true);
  });

  test("ruler label formats minutes and seconds", () => {
    expect(rulerLabel(0)).toBe("00:00");
    expect(rulerLabel(65_400)).toBe("01:05");
  });

  test("percent helper never divides by zero", () => {
    expect(pctOf(500, 1000)).toBe("50%");
    expect(pctOf(1, 0)).toBe("100%");
  });
});

describe("waveform and filmstrip", () => {
  test("peakIn returns the loudest bucket in range", () => {
    expect(peakIn([0.1, 0.9, 0.2, 0.3], 0, 0.5)).toBe(0.9);
    expect(peakIn([0.1, 0.9, 0.2, 0.3], 0.5, 1)).toBe(0.3);
    expect(peakIn([], 0, 1)).toBe(0);
  });

  test("wave is null without peaks and spans the trimmed width", () => {
    expect(buildWave(null, 300, trim(), 10_000)).toBeNull();
    expect(buildWave([], 300, trim(), 10_000)).toBeNull();
    const w = buildWave([0.5, 1, 0.25], 300, trim({ start_ms: 2000, end_ms: 8000 }), 10_000);
    expect(w?.w).toBe(300);
    expect(w?.d.startsWith("M0.6")).toBe(true);
  });

  test("film tiles cover the track, each showing the frame at its centre", () => {
    expect(filmTiles(500, 100, 10_000, null)).toEqual([null, null, null, null, null]);
    expect(filmTiles(300, 100, 3000, (ms) => ms)).toEqual([500, 1500, 2500]);
    expect(filmTiles(0, 0, 1000, () => 0).length).toBe(1);
  });

  test("tile width clamps extreme aspect ratios", () => {
    expect(filmTileWidth(1920, 1080)).toBe(Math.round(52 * (1920 / 1080)));
    expect(filmTileWidth(10, 10_000)).toBe(24);
    expect(filmTileWidth(100_000, 10)).toBe(208);
  });
});

describe("trim summaries", () => {
  test("cuts and trimmed duration", () => {
    const t = trim({
      start_ms: 1000,
      end_ms: 9000,
      cuts: [
        [2000, 2500],
        [4000, 3000],
      ],
    });
    expect(cutsTotalMs(t.cuts)).toBe(500);
    expect(trimmedDurationMs(t)).toBe(7500);
    expect(trimmedDurationMs(trim({ end_ms: 100, cuts: [[0, 5000]] }))).toBe(0);
  });

  test("silence summary pluralises and marks samples", () => {
    expect(silenceSummary(trim())).toBeNull();
    expect(silenceSummary(trim({ cuts: [[0, 1500]] }))).toBe("1 pause marked · 1.5s saved");
    expect(
      silenceSummary(
        trim({
          cuts: [
            [0, 500],
            [1000, 1500],
          ],
        }),
        true,
      ),
    ).toBe("Sample: 2 pauses marked · 1.0s saved");
  });

  test("trim dirtiness", () => {
    expect(isTrimDirty(trim(), 10_000)).toBe(false);
    expect(isTrimDirty(trim({ start_ms: 1 }), 10_000)).toBe(true);
    expect(isTrimDirty(trim({ cuts: [[1, 2]] }), 10_000)).toBe(true);
    expect(isTrimDirty(trim(), 12_000)).toBe(true);
  });

  test("speed cycles and unknown speeds restart at the first", () => {
    expect(nextSpeed(1)).toBe(1.25);
    expect(nextSpeed(2)).toBe(1);
    expect(nextSpeed(3)).toBe(1);
  });

  test("timeline zoom snaps to quarters within bounds", () => {
    expect(clampTimelineZoom(0)).toBe(1);
    expect(clampTimelineZoom(9)).toBe(8);
    expect(clampTimelineZoom(2.1)).toBe(2);
    expect(clampTimelineZoom(2.2)).toBe(2.25);
    expect(timelineZoomLabel(2)).toBe("2×");
    expect(timelineZoomLabel(2.25)).toBe("2.25×");
  });
});

describe("aim viewport", () => {
  const geo = {
    outW: 1000,
    outH: 600,
    pad: 100,
    frameX: 100,
    frameY: 100,
    frameW: 800,
    frameH: 400,
    barH: 0,
  };

  test("viewport stays inside the frame at the corners", () => {
    const style = aimViewportStyle(
      {
        id: "z",
        start_ms: 0,
        end_ms: 1000,
        target_x: 0,
        target_y: 1,
        scale: 2,
        easing: "smooth",
      },
      geo,
    );
    expect(style.left).toBe("10%");
    expect(style.width).toBe("40%");
    expect(style.top).toBe(`${((100 + 200) / 600) * 100}%`);
  });

  test("scales below 1 are treated as the full frame", () => {
    const style = aimViewportStyle(
      {
        id: "z",
        start_ms: 0,
        end_ms: 1,
        target_x: 0.5,
        target_y: 0.5,
        scale: 0.5,
        easing: "quick",
      },
      geo,
    );
    expect(style.width).toBe("80%");
  });
});

describe("quiet spans and range drags", () => {
  const quietMiddle = [
    ...Array.from({ length: 10 }, () => 0.4),
    ...Array.from({ length: 20 }, () => 0.01),
    ...Array.from({ length: 10 }, () => 0.5),
  ];

  test("an existing cut only hides the part of a quiet span it covers", () => {
    expect(detectQuietSpans(quietMiddle, 4_000, trim({ end_ms: 4_000 }))).toEqual([[1_000, 3_000]]);
    expect(
      detectQuietSpans(quietMiddle, 4_000, trim({ end_ms: 4_000, cuts: [[1_000, 2_000]] })),
    ).toEqual([[2_000, 3_000]]);
    expect(
      detectQuietSpans(quietMiddle, 4_000, trim({ end_ms: 4_000, cuts: [[1_100, 2_900]] })),
    ).toEqual([]);
    expect(detectQuietSpans(quietMiddle, 4_000, trim({ start_ms: 2_600, end_ms: 4_000 }))).toEqual(
      [],
    );
  });

  test("a block longer than its bounds stays inside them", () => {
    const moved = clampRangeDrag("move", 0, 9_000, 500, 400, 1_000, 4_000, [], 0);
    expect(moved.start).toBe(1_000);
    expect(moved.end).toBe(4_000);
  });

  test("snap targets include block ends and the live playhead", () => {
    const p = createDemoVideoProject();
    const targets = snapTargetsOf(p, 1_234.4);
    expect(targets).toContain(1_234);
    for (const z of p.zooms) expect(targets).toContain(z.end_ms);
    expect(targets).toEqual(targets.toSorted((a, b) => a - b));
  });

  test("a hidden region's start and end are snap targets", () => {
    const p = {
      ...createDemoVideoProject(),
      annotations: [
        {
          id: "m",
          kind: "blur" as const,
          x1: 0.1,
          y1: 0.1,
          x2: 0.2,
          y2: 0.2,
          color: "#000000",
          stroke_width: 0,
          start_ms: 2_345,
          end_ms: 5_432,
          anchor: "screen" as const,
        },
      ],
    };
    const targets = snapTargetsOf(p, 0);
    expect(targets).toContain(2_345);
    expect(targets).toContain(5_432);
  });
});

const range = (start_ms: number, end_ms: number) => ({ start_ms, end_ms });

describe("dense zoom ranges", () => {
  test("ranges whose centres sit closer than 12 px share one target and keep their times", () => {
    const ranges = [
      range(0, 2_000),
      range(500, 2_500),
      range(1_000, 3_000),
      range(200_000, 202_000),
    ];
    const groups = groupDenseRanges(ranges, 1280 / 7_200_000);
    expect(groups.map((g) => g.items.length)).toEqual([3, 1]);
    expect(groups[0]).toMatchObject({ startMs: 0, endMs: 3_000 });
    expect(groups[0]?.items).toEqual(ranges.slice(0, 3));
  });

  test("a long dense run splits into groups no wider than 96 px", () => {
    const total = 7_200_000;
    const ranges = Array.from({ length: 247 }, (_, i) =>
      range((i * total) / 247, (i * total) / 247 + 17_000),
    );
    const pxPerMs = 1100 / total;
    const groups = groupDenseRanges(ranges, pxPerMs);
    expect(groups.length).toBeGreaterThan(8);
    expect(groups.flatMap((g) => g.items)).toEqual(ranges);
    for (const g of groups) expect((g.endMs - g.startMs) * pxPerMs).toBeLessThanOrEqual(96);
  });

  test("at editing scale every range is its own target again", () => {
    const ranges = [range(0, 2_000), range(500, 2_500), range(1_000, 3_000)];
    expect(groupDenseRanges(ranges, 1280 / 20_000).every((g) => g.items.length === 1)).toBe(true);
  });

  test("zooming to a group frames it and always moves closer", () => {
    expect(zoomToFit(0, 3_000, 7_200_000, 1)).toBe(8);
    expect(zoomToFit(0, 50_000, 100_000, 1)).toBe(2);
    expect(zoomToFit(0, 90_000, 100_000, 3)).toBe(6);
  });
});
