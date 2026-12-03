import { devDataset, devProjects } from "./worstCase";
import { DEMO_VIDEO_TARGETS } from "./artwork";
import {
  type BackdropConfig,
  type CursorSample,
  DEFAULT_WEBCAM,
  type ReaperProject,
  type ScreenshotProject,
  type VideoProject,
} from "./types";

export const BACKDROP_PRESETS: (BackdropConfig & { label: string })[] = [
  {
    label: "Graphite",
    kind: "gradient",
    preset_id: "graphite",
    color_a: "#2A2A2E",
    color_b: "#18181B",
    color_c: "#0C0C0E",
    angle: 160,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Paper",
    kind: "gradient",
    preset_id: "porcelain",
    color_a: "#F5F4F0",
    color_b: "#ECEAE3",
    color_c: "#DCD9D0",
    angle: 150,
    noise: 0.01,
    halftone: false,
  },
  {
    label: "Sand",
    kind: "gradient",
    preset_id: "sand",
    color_a: "#E9DCC6",
    color_b: "#D3BD99",
    color_c: "#B39470",
    angle: 145,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Sage",
    kind: "gradient",
    preset_id: "sage",
    color_a: "#F4FBF2",
    color_b: "#A8CBA0",
    color_c: "#3F7A3D",
    angle: 145,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Aurora",
    kind: "gradient",
    preset_id: "aurora",
    color_a: "#FFE3E8",
    color_b: "#E7D6FF",
    color_c: "#8EB7FF",
    angle: 138,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Ocean",
    kind: "gradient",
    preset_id: "ocean",
    color_a: "#D7F9EE",
    color_b: "#36D9C6",
    color_c: "#062A4A",
    angle: 152,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Ember",
    kind: "gradient",
    preset_id: "ember",
    color_a: "#FF8B4D",
    color_b: "#C43B2E",
    color_c: "#230E18",
    angle: 148,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Dune",
    kind: "gradient",
    preset_id: "dune",
    color_a: "#F3D5C4",
    color_b: "#E2AE95",
    color_c: "#B97C68",
    angle: 140,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Moss",
    kind: "gradient",
    preset_id: "moss",
    color_a: "#5E6B55",
    color_b: "#36412F",
    color_c: "#1D2419",
    angle: 150,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Fog",
    kind: "gradient",
    preset_id: "fog",
    color_a: "#DAD6E0",
    color_b: "#BDB7C6",
    color_c: "#8E879A",
    angle: 150,
    noise: 0.02,
    halftone: false,
  },
  {
    label: "Obsidian",
    kind: "gradient",
    preset_id: "obsidian",
    color_a: "#141416",
    color_b: "#0B0B0C",
    color_c: "#08090A",
    angle: 165,
    noise: 0.01,
    halftone: false,
  },
  {
    label: "Ink",
    kind: "solid",
    preset_id: "ink",
    color_a: "#050506",
    color_b: "#050506",
    color_c: "#050506",
    angle: 0,
    noise: 0,
    halftone: false,
  },
];

export const DEFAULT_BACKDROP = BACKDROP_PRESETS[0]!;

const LEGACY_DEFAULT = { preset_id: "cobalt-dusk", color_a: "#0f172a", color_b: "#1d4ed8" };

/**
 * Projects saved by the 2026-12 audit build carry `frame.fit: "fill"` (a cursor-centred
 * cover crop) instead of `frame.reframe`; they open as Follow, like `FrameStyleWire` does.
 */
function migrateFrameFit<T extends ReaperProject>(p: T): T {
  if (p.kind !== "video") return p;
  const { fit, ...frame } = p.frame as typeof p.frame & { fit?: string };
  if (fit === undefined) return p;
  const reframe = frame.reframe ?? (fit === "fill" ? "follow" : undefined);
  return { ...p, frame: reframe ? { ...frame, reframe } : frame };
}

export function normalizeProject<T extends ReaperProject>(raw: T): T {
  const p = migrateFrameFit(raw);
  const b = p.backdrop;
  if (
    b &&
    b.preset_id === LEGACY_DEFAULT.preset_id &&
    b.color_a.toLowerCase() === LEGACY_DEFAULT.color_a &&
    b.color_b.toLowerCase() === LEGACY_DEFAULT.color_b
  ) {
    const { label: _label, ...rest } = DEFAULT_BACKDROP;
    void _label;
    return { ...p, backdrop: { ...rest } };
  }
  return p;
}

export function backdropOf(
  b: BackdropConfig & { label?: string },
  keepHalftone?: boolean,
): BackdropConfig {
  const { label: _label, ...rest } = b;
  void _label;
  return { ...rest, halftone: keepHalftone ?? Boolean(rest.halftone) };
}

export function backdropCss(b: BackdropConfig): string {
  if (b.kind === "transparent") {
    return "repeating-conic-gradient(#2A2A2E 0% 25%, #1F1F23 0% 50%) 50% / 16px 16px";
  }
  const base =
    b.kind === "solid"
      ? b.color_a
      : `linear-gradient(${b.angle}deg, ${b.color_a} 0%, ${b.color_b} 52%, ${b.color_c} 100%)`;
  if (b.halftone) {
    return `radial-gradient(rgba(10,10,12,0.16) 1px, transparent 1px) 0 0 / 7px 7px, ${base}`;
  }
  return base;
}

export const DEMO_VIDEO_ID = "demo-launch-take";
export const DEMO_SHOT_ID = "demo-shot-release";

export function isSampleProject(p: ReaperProject): boolean {
  return p.kind === "video" ? Boolean(p.demo_mode) : !p.image_path;
}

function demoCursor(totalMs: number): CursorSample[] {
  const { codeLine, merge, confirm } = DEMO_VIDEO_TARGETS;
  const keys: [number, number, number][] = [
    [0, 0.56, 0.78],
    [1800, codeLine.x, codeLine.y],
    [2800, codeLine.x + 0.004, codeLine.y],
    [3400, 0.3, 0.8],
    [6200, 0.32, 0.83],
    [7250, merge.x, merge.y],
    [8200, merge.x + 0.01, merge.y + 0.01],
    [9450, confirm.x, confirm.y],
    [10400, confirm.x - 0.004, confirm.y + 0.002],
    [totalMs, 0.66, 0.86],
  ];
  const clicks = new Set([2200, 7400, 9600]);
  const out: CursorSample[] = [];
  for (let t = 0; t <= totalMs; t += 50) {
    let i = 0;
    while (i < keys.length - 2 && (keys[i + 1]?.[0] ?? Infinity) <= t) i++;
    const k0 = keys[i] ?? [0, 0.5, 0.5];
    const k1 = keys[i + 1] ?? k0;
    const [t0, x0, y0] = k0;
    const [t1, x1, y1] = k1;
    const f = Math.max(0, Math.min(1, (t - t0) / Math.max(1, t1 - t0)));
    const e = f * f * (3 - 2 * f);
    const clicked = clicks.has(t);
    out.push({
      t_ms: t,
      x: x0 + (x1 - x0) * e,
      y: y0 + (y1 - y0) * e,
      clicked,
      button: clicked ? "left" : null,
    });
  }
  return out;
}

export function createDemoVideoProject(): VideoProject {
  const totalMs = 12000;
  const { codeLine, merge, confirm } = DEMO_VIDEO_TARGETS;
  return {
    kind: "video",
    id: DEMO_VIDEO_ID,
    title: "Pill drag fix",
    created_at: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
    video_path: "",
    width: 1920,
    height: 1080,
    fps: 60,
    duration_ms: totalMs,
    backdrop: backdropOf(BACKDROP_PRESETS[2] ?? DEFAULT_BACKDROP),
    frame: { padding: 112, radius: 18, shadow: 0.6, inset: 0, aspect: "16:9", browser_bar: false },
    trim: { start_ms: 0, end_ms: totalMs, cuts: [], speed: 1.0 },
    zooms: [
      {
        id: "z-1",
        start_ms: 1700,
        end_ms: 4300,
        target_x: codeLine.x,
        target_y: codeLine.y,
        scale: 1.6,
        easing: "smooth",
        auto: true,
      },
      {
        id: "z-2",
        start_ms: 6900,
        end_ms: 10300,
        target_x: merge.x - 0.06,
        target_y: (merge.y + confirm.y) / 2,
        scale: 1.8,
        easing: "smooth",
        auto: true,
      },
    ],
    chapters: [
      { t_ms: 0, title: "Open file" },
      { t_ms: 2200, title: "Edit" },
      { t_ms: 3000, title: "Run tests" },
      { t_ms: 6900, title: "Merge" },
    ],
    transition: "fade",
    smooth_cursor: true,
    click_ripples: true,
    show_keystrokes: true,
    cursor_scale: 1.2,
    webcam: { ...DEFAULT_WEBCAM, enabled: true, shape: "squircle", x: 0.92, y: 0.86, size: 0.17 },
    telemetry: {
      version: 1,
      width: 1920,
      height: 1080,
      fps: 60,
      duration_ms: totalMs,
      samples: demoCursor(totalMs),
      keystrokes: [
        { t_ms: 2450, label: "Ctrl + S" },
        { t_ms: 2950, label: "Ctrl + `" },
        { t_ms: 9550, label: "Enter" },
      ],
    },
    demo_mode: true,
  };
}

export const DEMO_SILENCES: [number, number][] = [
  [4500, 5600],
  [9100, 9500],
];

export function createDemoScreenshotProject(): ScreenshotProject {
  return {
    kind: "screenshot",
    id: DEMO_SHOT_ID,
    title: "Merge checks",
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
    image_path: "",
    width: 1440,
    height: 900,
    backdrop: backdropOf(BACKDROP_PRESETS[3] ?? DEFAULT_BACKDROP),
    frame: { padding: 96, radius: 14, shadow: 0.55, inset: 0, aspect: "auto", browser_bar: false },
    annotations: [
      {
        id: "ann-demo-1",
        kind: "rect",
        x1: 0.1,
        y1: 0.545,
        x2: 0.67,
        y2: 0.81,
        color: "#F5A524",
        stroke_width: 4,
      },
      {
        id: "ann-demo-2",
        kind: "step",
        x1: 0.1,
        y1: 0.545,
        x2: 0.1,
        y2: 0.545,
        color: "#F5A524",
        stroke_width: 4,
        step_number: 1,
      },
      {
        id: "ann-demo-3",
        kind: "arrow",
        x1: 0.36,
        y1: 0.985,
        x2: 0.268,
        y2: 0.886,
        color: "#0A0A0A",
        stroke_width: 4,
      },
      {
        id: "ann-demo-4",
        kind: "blur",
        x1: 0.694,
        y1: 0.342,
        x2: 0.79,
        y2: 0.388,
        color: "#0A0A0A",
        stroke_width: 4,
      },
    ],
    demo_seed: "dashboard",
  };
}

export function initialDemoProjects(): ReaperProject[] {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const dev = devProjects(devDataset(window.location.search));
    if (dev) return dev;
  }
  return [createDemoVideoProject(), createDemoScreenshotProject()];
}
