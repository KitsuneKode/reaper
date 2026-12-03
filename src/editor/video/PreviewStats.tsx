import { useEffect, useRef, useState } from "react";
import { cameraTimeMs } from "../../lib/cameraSync";
import { sourceToOutputMs } from "../../lib/spring";
import type { VideoPlayer } from "./useVideoPlayer";

const SAMPLE_MS = 500;
const SEEK_WINDOW = 20;

interface Sample {
  fps: number;
  dropped: number | null;
  decoded: number | null;
  seekLastMs: number | null;
  seekMedianMs: number | null;
  avDriftMs: number | null;
  camDriftMs: number | null;
  source: string;
  canvas: string;
}

const EMPTY: Sample = {
  fps: 0,
  dropped: null,
  decoded: null,
  seekLastMs: null,
  seekMedianMs: null,
  avDriftMs: null,
  camDriftMs: null,
  source: "—",
  canvas: "—",
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = values.toSorted((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? null;
}

function sourceLabel(v: HTMLVideoElement | null): string {
  if (!v || v.videoWidth === 0) return "—";
  const kind = /\.proxy\./.test(v.currentSrc)
    ? "Proxy"
    : /\.preview\./.test(v.currentSrc)
      ? "Preview"
      : "Original";
  return `${kind} ${v.videoWidth}×${v.videoHeight}`;
}

function ms(v: number | null, signed = false): string {
  if (v === null) return "—";
  const r = Math.round(v);
  return `${signed && r > 0 ? "+" : ""}${r} ms`;
}

/**
 * What the preview is doing, sampled twice a second while open: frames drawn, frames the
 * decoder dropped, how long seeks take, and how far audio and camera sit from the screen.
 */
/** How long the last seeks on `video` took, newest last. */
function useSeekTimes(video: HTMLVideoElement | null) {
  const seeksRef = useRef<number[]>([]);
  useEffect(() => {
    const seeks = seeksRef.current;
    seeks.length = 0;
    if (!video) return;
    let seekStart = 0;
    const onSeeking = () => {
      seekStart = performance.now();
    };
    const onSeeked = () => {
      if (!seekStart) return;
      seeks.push(performance.now() - seekStart);
      if (seeks.length > SEEK_WINDOW) seeks.shift();
      seekStart = 0;
    };
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    return () => {
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
    };
  }, [video]);
  return seeksRef;
}

/**
 * What the preview is doing, sampled twice a second while open: frames drawn, frames the
 * decoder dropped, how long seeks take, and how far audio and camera sit from the screen.
 */
export function PreviewStats({ player }: { player: VideoPlayer }) {
  const [s, setS] = useState<Sample>(EMPTY);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const seeksRef = useSeekTimes(video);
  const { videoRef, mixAudioRef, webcamVideoRef, canvasRef, drawCountRef, projectRef } = player;

  useEffect(() => {
    let watched: HTMLVideoElement | null = null;
    let base = { dropped: 0, decoded: 0 };
    let lastCount = drawCountRef.current;
    let lastAt = performance.now();
    const tick = () => {
      const v = videoRef.current;
      const q = v?.getVideoPlaybackQuality?.() ?? null;
      if (v !== watched) {
        watched = v;
        base = { dropped: q?.droppedVideoFrames ?? 0, decoded: q?.totalVideoFrames ?? 0 };
        setVideo(v);
      }
      const now = performance.now();
      const count = drawCountRef.current;
      const fps = ((count - lastCount) * 1000) / Math.max(1, now - lastAt);
      lastCount = count;
      lastAt = now;
      const p = projectRef.current;
      const screenMs = v && v.readyState >= 1 ? v.currentTime * 1000 : null;
      const mix = mixAudioRef.current;
      const avDriftMs =
        mix && !mix.paused && screenMs !== null
          ? mix.currentTime * 1000 - sourceToOutputMs(screenMs, p.trim)
          : null;
      const cam = webcamVideoRef.current;
      const camDriftMs =
        cam && !cam.srcObject && cam.readyState >= 1 && screenMs !== null
          ? cam.currentTime * 1000 - cameraTimeMs(p.camera_sync, screenMs).cameraMs
          : null;
      const c = canvasRef.current;
      const seeks = seeksRef.current;
      setS({
        fps,
        dropped: q ? q.droppedVideoFrames - base.dropped : null,
        decoded: q ? q.totalVideoFrames - base.decoded : null,
        seekLastMs: seeks.at(-1) ?? null,
        seekMedianMs: median(seeks),
        avDriftMs,
        camDriftMs,
        source: sourceLabel(v),
        canvas: c ? `${c.width}×${c.height}` : "—",
      });
    };
    tick();
    const timer = window.setInterval(tick, SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [videoRef, mixAudioRef, webcamVideoRef, canvasRef, drawCountRef, projectRef, seeksRef]);

  const rows: [string, string][] = [
    ["Preview", `${Math.round(s.fps)} fps`],
    ["Dropped", s.dropped === null ? "—" : `${s.dropped} of ${s.decoded ?? 0}`],
    ["Seek", `${ms(s.seekLastMs)} · median ${ms(s.seekMedianMs)}`],
    ["A/V drift", s.avDriftMs === null ? "in the video" : ms(s.avDriftMs, true)],
    ["Camera drift", s.camDriftMs === null ? "—" : ms(s.camDriftMs, true)],
    ["Source", s.source],
    ["Canvas", s.canvas],
  ];
  return (
    <section className="ve-stats mono tnum" aria-label="Preview stats">
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p>Shift F12 closes</p>
    </section>
  );
}
