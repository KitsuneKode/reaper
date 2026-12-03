import { createDemoScreenshotProject, createDemoVideoProject } from "./presets";
import type { ReaperProject, ScreenshotProject, VideoProject, ZoomKeyframe } from "./types";

export type DevDataset = "demo" | "worst" | "empty" | "one" | "huge";

export const DEV_DATASETS: { value: DevDataset; label: string }[] = [
  { value: "demo", label: "Demo" },
  { value: "worst", label: "Worst case" },
  { value: "empty", label: "Empty" },
  { value: "one", label: "One" },
  { value: "huge", label: "1,200" },
];

const isDataset = (v: string | null): v is DevDataset =>
  v === "demo" || v === "worst" || v === "empty" || v === "one" || v === "huge";

export function devDataset(search: string): DevDataset {
  const v = new URLSearchParams(search).get("data");
  return isDataset(v) ? v : "demo";
}

const MINUTE = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function video(id: string, over: Partial<VideoProject>): VideoProject {
  return {
    ...createDemoVideoProject(),
    id,
    demo_mode: false,
    video_path: `/missing/${id}.mp4`,
    ...over,
  };
}

function shot(id: string, over: Partial<ScreenshotProject>): ScreenshotProject {
  return {
    ...createDemoScreenshotProject(),
    id,
    image_path: `/missing/${id}.png`,
    ...over,
  };
}

function manyZooms(count: number, totalMs: number): ZoomKeyframe[] {
  const span = totalMs / count;
  return Array.from({ length: count }, (_, i) => ({
    id: `wz-${i}`,
    start_ms: Math.round(i * span),
    end_ms: Math.round(i * span + Math.max(300, span * 0.6)),
    target_x: 0.5,
    target_y: 0.5,
    scale: 1.2 + (i % 10) / 10,
    easing: "smooth",
    auto: i % 3 === 0,
  }));
}

function worstVideos(): VideoProject[] {
  const long = 2 * 60 * 60_000 + 3 * 60_000 + 45_000;
  const takes = Array.from({ length: 40 }, (_, i) => ({
    id: `vo-w${i}`,
    path: `/missing/vo-${i}.webm`,
    start_ms: i * 3000,
    duration_ms: i === 7 ? 200 : 2600,
    gain: 1,
  }));
  takes.push({
    id: "vo-overlap",
    path: "/missing/vo-o.webm",
    start_ms: 1500,
    duration_ms: 4000,
    gain: 1,
  });
  takes.push({
    id: "vo-end",
    path: "/missing/vo-e.webm",
    start_ms: 119_500,
    duration_ms: 500,
    gain: 1,
  });
  return [
    video("w-long-title", {
      title:
        "Q4 launch walkthrough — onboarding, billing settings and the new Hyprland workspace switcher (final, re-recorded after the demo-day crash)",
      created_at: ago(30_000),
      duration_ms: 120_000,
      trim: { start_ms: 0, end_ms: 120_000, cuts: [], speed: 1 },
      zooms: manyZooms(60, 120_000),
      audio_mix: {
        denoise_mic: true,
        highpass_mic: true,
        normalize_lufs: true,
        target_lufs: -16,
        mic_gain: 1,
        system_gain: 1,
        music_gain: 0.25,
        auto_duck_music: true,
        voiceovers: takes,
      },
    }),
    video("w-one-letter", {
      title: "x",
      created_at: ago(2 * MINUTE),
      duration_ms: 999,
      zooms: manyZooms(1, 999),
    }),
    video("w-cyrillic", {
      title: "Отчёт о релизе 2.4 — Łódź, Kraków i Gdańsk",
      created_at: ago(3 * 365 * 24 * 60 * MINUTE),
      duration_ms: long,
      trim: { start_ms: 0, end_ms: long, cuts: [], speed: 1 },
      zooms: manyZooms(247, long),
    }),
    video("w-emoji", {
      title: "🚀 Ship it",
      created_at: new Date(Date.now() + 5 * MINUTE).toISOString(),
      duration_ms: 0,
    }),
    video("w-empty-title", { title: "", created_at: "not a date", zooms: [] }),
  ];
}

function worstShots(): ScreenshotProject[] {
  return [
    shot("ws-ocr", {
      title: "Error dialog from the billing settings page after saving a card that expired in 2019",
      created_at: ago(5 * MINUTE),
      ocr_text: "Error ".repeat(4000),
    }),
    shot("ws-missing", {
      title: "Screenshot 2026-12-02 at 22.41.07",
      created_at: ago(26 * 60 * MINUTE),
    }),
    shot("ws-tiny", { title: "a", created_at: ago(MINUTE), width: 1, height: 1 }),
  ];
}

function hugeLibrary(): ReaperProject[] {
  return Array.from({ length: 1200 }, (_, i) =>
    video(`h-${i}`, {
      title: `Take ${i + 1} — ${i % 7 === 0 ? "customer onboarding walkthrough with long title" : "fix"}`,
      created_at: ago(i * 37 * MINUTE),
      duration_ms: (i % 50) * 7000,
    }),
  );
}

export function devProjects(dataset: DevDataset): ReaperProject[] | null {
  switch (dataset) {
    case "worst":
      return [...worstVideos(), ...worstShots()];
    case "empty":
      return [];
    case "one":
      return [
        video("one-video", { title: "Only take", zooms: manyZooms(1, 12_000) }),
        shot("one-shot", { title: "Only shot" }),
      ];
    case "huge":
      return hugeLibrary();
    default:
      return null;
  }
}
