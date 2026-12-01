import { DEFAULT_WEBCAM, type AccentId, type BackdropConfig, type ReaperProject, type ScreenshotProject, type VideoProject } from "./types";

export const ACCENTS: { id: AccentId; label: string; swatch: string }[] = [
  { id: "cobalt", label: "Cobalt", swatch: "#2563eb" },
  { id: "ultraviolet", label: "Ultraviolet", swatch: "#7c3aed" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "amber", label: "Amber", swatch: "#f59e0b" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
];

export const BACKDROP_PRESETS: (BackdropConfig & { label: string })[] = [
  {
    label: "Cobalt Dusk",
    kind: "gradient",
    preset_id: "cobalt-dusk",
    color_a: "#0f172a",
    color_b: "#1d4ed8",
    color_c: "#6d28d9",
    angle: 135,
    noise: 0.04,
  },
  {
    label: "Aegean Daylight",
    kind: "gradient",
    preset_id: "aegean-daylight",
    color_a: "#0ea5e9",
    color_b: "#2563eb",
    color_c: "#e0f2fe",
    angle: 125,
    noise: 0.02,
  },
  {
    label: "Ultraviolet Silk",
    kind: "gradient",
    preset_id: "ultraviolet-silk",
    color_a: "#1e1b4b",
    color_b: "#7c3aed",
    color_c: "#ec4899",
    angle: 140,
    noise: 0.04,
  },
  {
    label: "Emerald Mist",
    kind: "gradient",
    preset_id: "emerald-mist",
    color_a: "#064e3b",
    color_b: "#059669",
    color_c: "#34d399",
    angle: 130,
    noise: 0.03,
  },
  {
    label: "Sunset Peach",
    kind: "gradient",
    preset_id: "sunset-peach",
    color_a: "#f97316",
    color_b: "#ec4899",
    color_c: "#6366f1",
    angle: 120,
    noise: 0.03,
  },
  {
    label: "Porcelain Studio",
    kind: "gradient",
    preset_id: "porcelain-studio",
    color_a: "#e2e8f0",
    color_b: "#f8fafc",
    color_c: "#cbd5e1",
    angle: 145,
    noise: 0.01,
  },
  {
    label: "Obsidian Carbon",
    kind: "solid",
    preset_id: "obsidian-carbon",
    color_a: "#090a0e",
    color_b: "#11131a",
    color_c: "#181b25",
    angle: 135,
    noise: 0.02,
  },
];

export function backdropCss(b: BackdropConfig): string {
  if (b.kind === "transparent") {
    return "repeating-conic-gradient(#262936 0% 25%, #1a1d27 0% 50%) 50% / 16px 16px";
  }
  if (b.kind === "solid") {
    return b.color_a;
  }
  return `linear-gradient(${b.angle}deg, ${b.color_a} 0%, ${b.color_b} 52%, ${b.color_c} 100%)`;
}

export function createDemoVideoProject(): VideoProject {
  const samples = [];
  const totalMs = 12000;
  for (let t = 0; t <= totalMs; t += 100) {
    const p = t / totalMs;
    const x = 0.22 + 0.56 * (0.5 - 0.5 * Math.cos(p * Math.PI * 2.2));
    const y = 0.32 + 0.38 * Math.sin(p * Math.PI * 1.7 + 0.3) * 0.5 + 0.18;
    const clicked = t === 2200 || t === 6800 || t === 9600;
    samples.push({ t_ms: t, x, y, clicked, button: clicked ? "left" : null });
  }
  return {
    kind: "video",
    id: "demo-launch-take",
    title: "Product Launch Demo · Auto-Zoom",
    created_at: new Date().toISOString(),
    video_path: "",
    width: 1920,
    height: 1080,
    fps: 60,
    duration_ms: totalMs,
    backdrop: { ...BACKDROP_PRESETS[0] },
    frame: {
      padding: 52,
      radius: 20,
      shadow: 0.72,
      inset: 0,
      aspect: "16:9",
      browser_bar: true,
    },
    trim: { start_ms: 0, end_ms: totalMs, cuts: [], speed: 1.0 },
    zooms: [
      { id: "z-1", start_ms: 1700, end_ms: 4200, target_x: 0.34, target_y: 0.44, scale: 1.65, easing: "smooth", auto: true },
      { id: "z-2", start_ms: 6300, end_ms: 8900, target_x: 0.68, target_y: 0.56, scale: 1.85, easing: "quick", auto: true },
    ],
    chapters: [
      { t_ms: 0, title: "Intro · Overview" },
      { t_ms: 1700, title: "Auto-Zoom Focus" },
      { t_ms: 6300, title: "NVENC Pipeline" },
      { t_ms: 9500, title: "Ship Launch Cut" },
    ],
    transition: "fade",
    smooth_cursor: true,
    click_ripples: true,
    show_keystrokes: true,
    cursor_scale: 1.2,
    webcam: { ...DEFAULT_WEBCAM, enabled: true, shape: "squircle", x: 0.87, y: 0.78, size: 0.21 },
    telemetry: {
      version: 1,
      width: 1920,
      height: 1080,
      fps: 60,
      duration_ms: totalMs,
      samples,
      keystrokes: [
        { t_ms: 2100, label: "Super + R" },
        { t_ms: 6700, label: "Ctrl + K" },
        { t_ms: 9500, label: "Enter" },
      ],
    },
    demo_mode: true,
  };
}

export function createDemoScreenshotProject(): ScreenshotProject {
  return {
    kind: "screenshot",
    id: "demo-shot-release",
    title: "Release Dashboard · Annotated",
    created_at: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
    image_path: "",
    width: 1440,
    height: 900,
    backdrop: { ...BACKDROP_PRESETS[1] },
    frame: {
      padding: 48,
      radius: 20,
      shadow: 0.65,
      inset: 0,
      aspect: "16:9",
      browser_bar: false,
    },
    annotations: [
      {
        id: "ann-demo-1",
        kind: "arrow",
        x1: 0.28,
        y1: 0.30,
        x2: 0.48,
        y2: 0.44,
        color: "#2563eb",
        stroke_width: 4,
      },
      {
        id: "ann-demo-2",
        kind: "step",
        x1: 0.51,
        y1: 0.46,
        x2: 0.51,
        y2: 0.46,
        color: "#10b981",
        stroke_width: 3,
        step_number: 1,
      },
      {
        id: "ann-demo-3",
        kind: "rect",
        x1: 0.642,
        y1: 0.708,
        x2: 0.898,
        y2: 0.816,
        color: "#10b981",
        stroke_width: 3,
      },
    ],
    demo_seed: "dashboard",
  };
}

export function initialDemoProjects(): ReaperProject[] {
  return [createDemoVideoProject(), createDemoScreenshotProject()];
}
