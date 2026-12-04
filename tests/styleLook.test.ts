import { describe, expect, test } from "bun:test";
import { applyLook, lookOf } from "../src/editor/video/styleLook";
import { createDemoVideoProject } from "../src/lib/presets";
import type { VideoProject } from "../src/lib/types";

function take(over: Partial<VideoProject> = {}): VideoProject {
  return { ...createDemoVideoProject(), ...over };
}

const styled = take({
  backdrop: { ...take().backdrop, color_a: "#123456", angle: 33 },
  frame: { ...take().frame, padding: 0.12, radius: 22 },
  format: "shorts",
  transition: "fade",
  cursor_scale: 1.8,
  cursor_style: "dot",
  click_ripples: false,
  caption_style: { position: "top", preset: "bold", font_scale: 1.3 },
  webcam: {
    enabled: true,
    shape: "square",
    x: 0.1,
    y: 0.2,
    size: 0.3,
    mirror: false,
    auto_shrink_on_zoom: false,
    border: false,
    crop_zoom: 2,
    crop_x: 0.4,
    crop_y: -0.2,
    bg_blur: 0.5,
    layout: "stack",
    keyframes: [{ id: "a", start_ms: 0, end_ms: 900, mode: "hidden" }],
  },
  audio_mix: {
    denoise_mic: false,
    highpass_mic: true,
    normalize_lufs: true,
    target_lufs: -14,
    mic_gain: 1.2,
    system_gain: 0.5,
    music_path: "/music/theirs.mp3",
    music_gain: 0.3,
    auto_duck_music: true,
    duck_depth_db: -18,
    voiceovers: [{ id: "vo", path: "/vo/theirs.webm", start_ms: 0, duration_ms: 1, gain: 1 }],
  },
  captions: [{ start_ms: 0, end_ms: 1000, text: "their words" }],
});

describe("style presets", () => {
  test("a look holds only the style, never the take's own media or moves", () => {
    const json = JSON.stringify(lookOf(styled));
    for (const leak of [
      "theirs",
      "their words",
      "keyframes",
      "crop_",
      "enabled",
      "voiceovers",
      "music_path",
      "zooms",
      "trim",
    ]) {
      expect(json).not.toContain(leak);
    }
    expect(lookOf(styled).audio.duck_depth_db).toBe(-18);
    expect(lookOf(take()).audio.duck_attack_ms).toBe(150);
  });

  test("applying a look restyles a take and keeps everything that is its own", () => {
    const mine = take({
      webcam: {
        enabled: false,
        shape: "circle",
        x: 0.8,
        y: 0.8,
        size: 0.2,
        mirror: true,
        auto_shrink_on_zoom: true,
        border: true,
        crop_x: 0.1,
        keyframes: [{ id: "mine", start_ms: 10, end_ms: 20, mode: "full" }],
      },
      audio_mix: {
        ...take().audio_mix!,
        music_path: "/music/mine.mp3",
        voiceovers: [{ id: "m", path: "/vo/mine.webm", start_ms: 5, duration_ms: 1, gain: 1 }],
      },
      preview_audio_path: "/media/mix.opus",
    });
    const next = { ...mine, ...applyLook(mine, lookOf(styled)) };
    expect(lookOf(next)).toEqual(lookOf(styled));
    expect(next.webcam?.enabled).toBe(false);
    expect(next.webcam?.crop_x).toBe(0.1);
    expect(next.webcam?.keyframes?.[0]?.id).toBe("mine");
    expect(next.audio_mix?.music_path).toBe("/music/mine.mp3");
    expect(next.audio_mix?.voiceovers?.[0]?.path).toBe("/vo/mine.webm");
    expect(next.preview_audio_path).toBeNull();
    expect(next.zooms).toBe(mine.zooms);
    expect(next.captions).toBe(mine.captions);
  });

  test("a mastered mix survives a look whose mix settings match", () => {
    const mine = take({ preview_audio_path: "/media/mix.opus" });
    const patch = applyLook(mine, { ...lookOf(styled), audio: lookOf(mine).audio });
    expect("preview_audio_path" in patch).toBe(false);
  });
});
