import {
  type AudioMixConfig,
  DEFAULT_AUDIO_MIX,
  DEFAULT_CAPTION_STYLE,
  DEFAULT_WEBCAM,
  type MixLook,
  type StudioLook,
  type VideoProject,
  type WebcamConfig,
  type WebcamLook,
} from "../../lib/types";
import { DEFAULT_DUCK } from "./duckShape";

function webcamLook(w: WebcamConfig): WebcamLook {
  return {
    shape: w.shape,
    x: w.x,
    y: w.y,
    size: w.size,
    mirror: w.mirror,
    auto_shrink_on_zoom: w.auto_shrink_on_zoom,
    border: w.border,
    bg_blur: w.bg_blur ?? 0,
    layout: w.layout,
  };
}

function mixLook(m: AudioMixConfig): MixLook {
  return {
    denoise_mic: m.denoise_mic,
    highpass_mic: m.highpass_mic,
    normalize_lufs: m.normalize_lufs,
    target_lufs: m.target_lufs,
    mic_gain: m.mic_gain,
    system_gain: m.system_gain,
    music_gain: m.music_gain,
    auto_duck_music: m.auto_duck_music,
    duck_depth_db: m.duck_depth_db ?? DEFAULT_DUCK.depthDb,
    duck_attack_ms: m.duck_attack_ms ?? DEFAULT_DUCK.attackMs,
    duck_release_ms: m.duck_release_ms ?? DEFAULT_DUCK.releaseMs,
  };
}

/** The look of a take, field by field, so nothing that belongs to the recording comes along. */
export function lookOf(p: VideoProject): StudioLook {
  return {
    backdrop: p.backdrop,
    frame: p.frame,
    format: p.format ?? null,
    transition: p.transition ?? "cut",
    smooth_cursor: p.smooth_cursor,
    click_ripples: p.click_ripples,
    show_keystrokes: p.show_keystrokes,
    cursor_scale: p.cursor_scale,
    cursor_style: p.cursor_style ?? "default",
    caption_style: p.caption_style ?? DEFAULT_CAPTION_STYLE,
    webcam: webcamLook(p.webcam ?? DEFAULT_WEBCAM),
    audio: mixLook(p.audio_mix ?? DEFAULT_AUDIO_MIX),
  };
}

const sameMix = (a: MixLook, b: MixLook) =>
  (Object.keys(a) as (keyof MixLook)[]).every((k) => a[k] === b[k]);

/**
 * The patch that gives `p` a preset's look. The camera keeps whether it's on, its keyframes
 * and its crop; the mix keeps its narration and music file. A mastered mix is dropped only
 * when the mix settings change.
 */
export function applyLook(p: VideoProject, look: StudioLook): Partial<VideoProject> {
  const mix = p.audio_mix ?? DEFAULT_AUDIO_MIX;
  const audioChanged = !sameMix(mixLook(mix), mixLook({ ...mix, ...look.audio }));
  return {
    backdrop: look.backdrop,
    frame: look.frame,
    format: look.format,
    transition: look.transition,
    smooth_cursor: look.smooth_cursor,
    click_ripples: look.click_ripples,
    show_keystrokes: look.show_keystrokes,
    cursor_scale: look.cursor_scale,
    cursor_style: look.cursor_style,
    caption_style: look.caption_style,
    webcam: {
      ...(p.webcam ?? DEFAULT_WEBCAM),
      ...webcamLook({ ...DEFAULT_WEBCAM, ...look.webcam }),
    },
    audio_mix: { ...mix, ...mixLook({ ...mix, ...look.audio }) },
    ...(audioChanged ? { preview_audio_path: null } : {}),
  };
}
