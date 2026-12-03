import { drawDemoStudioFrame } from "../../lib/artwork";
import { fetchProjectPeaks, mediaUrl } from "../../lib/bridge";
import { DEMO_SILENCES } from "../../lib/presets";
import type { VideoProject } from "../../lib/types";
import { clampAspect, filmTimes } from "./timeline";

const FILM_THUMB_H = 72;
const MAX_DECODE_MS = 10 * 60 * 1000;
const SEEK_TIMEOUT_MS = 4000;

export function videoSources(project: VideoProject, mixRev: number) {
  const demo = Boolean(project.demo_mode);
  const mixUrl = demo ? null : mediaUrl(project.preview_audio_path);
  const videoSrc = demo ? null : mediaUrl(project.proxy_path || project.video_path);
  const packedSrc = demo || !project.webcam_path ? null : mediaUrl(project.preview_video?.path);
  return {
    videoSrc,
    playbackSrc: packedSrc ?? videoSrc,
    webcamFileSrc: packedSrc ? null : mediaUrl(project.webcam_path),
    mixAudioSrc: mixUrl ? `${mixUrl}${mixUrl.includes("?") ? "&" : "?"}rev=${mixRev}` : null,
  };
}

export type VideoSources = ReturnType<typeof videoSources>;

export function demoPeaks(durationMs: number, n = 480): number[] {
  const out: number[] = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < n; i++) {
    const t = (i / n) * durationMs;
    const quiet =
      t < 900 || DEMO_SILENCES.some(([a, b]) => t >= a + 80 && t < b - 80) || t > durationMs - 500;
    const syllable = 0.5 + 0.5 * Math.sin(t / 130 + Math.sin(t / 610) * 2);
    const phrase = 0.55 + 0.45 * Math.sin(t / 1400 + 1.2);
    out.push(
      quiet ? 0.03 + rnd() * 0.03 : Math.min(1, 0.12 + syllable * phrase * 0.75 + rnd() * 0.18),
    );
  }
  return out;
}

function audioContextCtor(): typeof AudioContext | undefined {
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function bucketPeaks(data: Float32Array, n: number): number[] {
  const step = Math.max(1, Math.floor(data.length / n));
  const peaks: number[] = [];
  let max = 0;
  for (let i = 0; i < n; i++) {
    let peak = 0;
    const start = i * step;
    const end = Math.min(data.length, start + step);
    for (let j = start; j < end; j += 8) peak = Math.max(peak, Math.abs(data[j] ?? 0));
    peaks.push(peak);
    max = Math.max(max, peak);
  }
  return max > 0 ? peaks.map((p) => Math.sqrt(p / max)) : peaks;
}

async function decodePeaks(url: string, signal: AbortSignal, n = 600): Promise<number[] | null> {
  const AC = audioContextCtor();
  if (!AC) return null;
  const res = await window.fetch(url, { signal });
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  const ctx = new AC();
  try {
    const audio = await ctx.decodeAudioData(buf);
    return bucketPeaks(audio.getChannelData(0), n);
  } finally {
    void ctx.close();
  }
}

export async function loadPeaks(
  projectId: string,
  videoSrc: string,
  durationMs: number,
  signal: AbortSignal,
): Promise<number[] | null> {
  const cached = await fetchProjectPeaks(projectId);
  if (signal.aborted) return null;
  if (cached && cached.length > 0) return cached;
  if (durationMs > MAX_DECODE_MS) return null;
  return decodePeaks(videoSrc, signal).catch(() => null);
}

function grabFrame(canvas: HTMLCanvasElement): string | null {
  try {
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

function renderDemoFilmstrip(tw: number, th: number, times: number[]): string[] {
  const canvas = document.createElement("canvas");
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  const out: string[] = [];
  for (const t of times) {
    drawDemoStudioFrame(ctx, tw, th, t);
    const url = grabFrame(canvas);
    if (!url) break;
    out.push(url);
  }
  return out;
}

function seekVideo(v: HTMLVideoElement, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      window.clearTimeout(timer);
      v.removeEventListener("seeked", onSeeked);
      v.removeEventListener("error", onError);
      resolve(ok);
    };
    const onSeeked = () => finish(true);
    const onError = () => finish(false);
    const timer = window.setTimeout(() => finish(false), SEEK_TIMEOUT_MS);
    v.addEventListener("seeked", onSeeked);
    v.addEventListener("error", onError);
    v.currentTime = ms / 1000;
  });
}

function whenLoaded(v: HTMLVideoElement): Promise<void> {
  return new Promise<void>((resolve) => {
    if (v.readyState >= 1) {
      resolve();
      return;
    }
    v.addEventListener("loadeddata", () => resolve(), { once: true });
    v.addEventListener("error", () => resolve(), { once: true });
  });
}

async function grabFrames(
  v: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  times: number[],
  signal: AbortSignal,
): Promise<string[]> {
  const out: string[] = [];
  for (const t of times) {
    if (signal.aborted) return [];
    const ok = await seekVideo(v, t);
    if (signal.aborted) return [];
    if (!ok || v.videoWidth === 0) continue;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const url = grabFrame(canvas);
    if (!url) break;
    out.push(url);
  }
  return out;
}

async function extractVideoFilmstrip(
  videoSrc: string,
  times: number[],
  tw: number,
  th: number,
  signal: AbortSignal,
): Promise<string[]> {
  const canvas = document.createElement("canvas");
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  const v = document.createElement("video");
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = videoSrc;
  try {
    await whenLoaded(v);
    return await grabFrames(v, canvas, ctx, times, signal);
  } finally {
    v.removeAttribute("src");
    v.load();
  }
}

export async function loadFilmstrip(
  project: Pick<VideoProject, "width" | "height" | "duration_ms" | "demo_mode">,
  videoSrc: string | null,
  signal: AbortSignal,
): Promise<string[]> {
  const th = FILM_THUMB_H;
  const tw = Math.round(th * clampAspect(project.width, project.height));
  const times = filmTimes(project.duration_ms);
  if (project.demo_mode) return renderDemoFilmstrip(tw, th, times);
  if (!videoSrc) return [];
  return extractVideoFilmstrip(videoSrc, times, tw, th, signal);
}
