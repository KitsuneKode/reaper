import { useCallback, useEffect, useRef, useState } from "react";
import { useDelayedFlag, useFlash } from "../../hooks/useFlash";
import {
  chapterTitleAt,
  editSegments,
  formatTimecode,
  skipCutAt,
  sourceToMixMs,
} from "../../lib/spring";
import type { VideoProject } from "../../lib/types";
import { drawVideoComposite } from "../composite";
import { SHUTTLE_MAX } from "./constants";
import { shouldForgetPlayhead } from "./projectEdits";
import { frameStepTarget, nextShuttle, reverseTarget } from "./timeline";

export type HoldSource = "space" | "pointer";

interface HoldState {
  active: boolean;
  wasPlaying: boolean;
  source: HoldSource | null;
}

type MonitorVideos = Record<string, HTMLVideoElement | null>;

const IDLE_HOLD: HoldState = { active: false, wasPlaying: false, source: null };
const OSD_MS = 900;
const SPINNER_DELAY_MS = 300;
const HOLD_RATE = 2;

interface ShuttleState {
  dir: -1 | 0 | 1;
  rate: number;
}

const IDLE_SHUTTLE: ShuttleState = { dir: 0, rate: 1 };

function eachMonitor(videos: MonitorVideos, fn: (v: HTMLVideoElement) => void) {
  for (const v of Object.values(videos)) if (v) fn(v);
}

function playQuietly(el: HTMLMediaElement) {
  void el.play().catch(() => undefined);
}

function releasePipStream(pv: HTMLVideoElement | null) {
  if (!pv) return;
  const s = pv.srcObject;
  if (s instanceof MediaStream) for (const t of s.getTracks()) t.stop();
  pv.srcObject = null;
}

function alignMedia(el: HTMLMediaElement, ms: number, slopMs: number) {
  if (Math.abs(el.currentTime * 1000 - ms) > slopMs) el.currentTime = ms / 1000;
}

function nextFrameMs(
  p: VideoProject,
  vid: HTMLVideoElement | null,
  from: number,
  dt: number,
  rate: number,
  presentedMs?: number,
) {
  if (vid && !p.demo_mode && vid.readyState >= 2) {
    const at = presentedMs ?? vid.currentTime * 1000;
    const skipped = skipCutAt(at, p.trim.cuts);
    if (skipped !== at) vid.currentTime = skipped / 1000;
    return skipped;
  }
  return skipCutAt(from + Math.min(64, dt) * rate, p.trim.cuts);
}

type FrameTick = (now: number, presentedMs?: number) => void;

export function canFollowVideoClock(
  vid: HTMLVideoElement | null,
  demo: boolean | undefined,
): vid is HTMLVideoElement {
  return Boolean(
    vid &&
    !demo &&
    typeof vid.requestVideoFrameCallback === "function" &&
    vid.readyState >= 2 &&
    !vid.paused &&
    !vid.seeking &&
    !vid.ended,
  );
}

function scheduleFrame(
  vid: HTMLVideoElement | null,
  demo: boolean | undefined,
  tick: FrameTick,
): () => void {
  if (canFollowVideoClock(vid, demo)) {
    const id = vid.requestVideoFrameCallback((now, meta) => tick(now, meta.mediaTime * 1000));
    return () => vid.cancelVideoFrameCallback(id);
  }
  const id = requestAnimationFrame((now) => tick(now));
  return () => cancelAnimationFrame(id);
}

interface PlayerOptions {
  project: VideoProject;
  initialPlayhead: number;
  storageKey: string;
  mixAudioSrc: string | null;
  aimActive: boolean;
}

export function useVideoPlayer({
  project,
  initialPlayhead,
  storageKey,
  mixAudioSrc,
  aimActive,
}: PlayerOptions) {
  const [playing, setPlaying] = useState(false);
  const [holdFast, setHoldFast] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const { value: osd, show: showOsd } = useFlash<string>();
  const buffering = useDelayedFlag(SPINNER_DELAY_MS);

  const projectRef = useRef(project);
  const playheadRef = useRef(initialPlayhead);
  const playingRef = useRef(false);
  const aimRef = useRef(aimActive);
  const holdRef = useRef<HoldState>(IDLE_HOLD);
  const volumeRef = useRef(0.9);
  const mutedRef = useRef(false);
  const voiceMuteRef = useRef(false);
  const mixActiveRef = useRef(Boolean(mixAudioSrc));
  const trackWidthRef = useRef(800);
  const tlZoomRef = useRef(1);
  const chapterRef = useRef<string | null>(null);
  const scrubRef = useRef<{ id: number; wasPlaying: boolean } | null>(null);
  const shuttleRef = useRef<ShuttleState>(IDLE_SHUTTLE);
  const reverseRafRef = useRef(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mixAudioRef = useRef<HTMLAudioElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  const monitorVideosRef = useRef<MonitorVideos>({});
  const tlScrollRef = useRef<HTMLDivElement>(null);
  const playheadElRef = useRef<HTMLDivElement>(null);
  const timecodeElRef = useRef<HTMLSpanElement>(null);
  const chapterElRef = useRef<HTMLSpanElement>(null);

  const flashOsd = useCallback((msg: string) => showOsd(msg, OSD_MS), [showOsd]);

  const drawFrame = useCallback((p: VideoProject, aiming: boolean, ms: number) => {
    const c = canvasRef.current;
    if (!c || c.width === 0) return;
    drawVideoComposite(c, aiming ? { ...p, zooms: [] } : p, ms, {
      video: videoRef.current,
      webcam: webcamVideoRef.current,
      monitors: monitorVideosRef.current,
    });
  }, []);

  const renderAt = useCallback(
    (ms: number) => drawFrame(projectRef.current, aimRef.current, ms),
    [drawFrame],
  );

  const followPlayhead = useCallback((x: number) => {
    const sc = tlScrollRef.current;
    if (!sc || tlZoomRef.current <= 1 || scrubRef.current) return;
    const left = sc.scrollLeft;
    if (x < left || x > left + sc.clientWidth - 48) sc.scrollLeft = Math.max(0, x - 48);
  }, []);

  const syncUi = useCallback(
    (ms: number) => {
      const p = projectRef.current;
      const x = (ms / Math.max(1, p.duration_ms)) * trackWidthRef.current;
      followPlayhead(x);
      if (playheadElRef.current) playheadElRef.current.style.transform = `translate3d(${x}px,0,0)`;
      if (timecodeElRef.current) timecodeElRef.current.textContent = formatTimecode(ms);
      const ch = chapterTitleAt(ms, p.chapters, p.zooms);
      if (ch === chapterRef.current) return;
      chapterRef.current = ch;
      if (chapterElRef.current) chapterElRef.current.textContent = ch ?? "";
    },
    [followPlayhead],
  );

  const syncMixAudio = useCallback((sourceMs: number, force = false) => {
    const a = mixAudioRef.current;
    if (!a || !mixActiveRef.current || a.readyState < 1) return;
    const trim = projectRef.current.trim;
    const target = sourceToMixMs(sourceMs, editSegments(trim)) / Math.max(0.25, trim.speed) / 1000;
    if (force || Math.abs(a.currentTime - target) > 0.12) a.currentTime = target;
  }, []);

  const setPlayingBoth = useCallback((next: boolean) => {
    playingRef.current = next;
    setPlaying(next);
  }, []);

  const seekTo = useCallback(
    (ms: number) => {
      const { trim } = projectRef.current;
      const clamped = skipCutAt(Math.max(trim.start_ms, Math.min(trim.end_ms, ms)), trim.cuts);
      playheadRef.current = clamped;
      const vid = videoRef.current;
      if (vid && vid.readyState >= 1) vid.currentTime = clamped / 1000;
      eachMonitor(monitorVideosRef.current, (mv) => {
        if (mv.readyState >= 1) mv.currentTime = clamped / 1000;
      });
      syncMixAudio(clamped, true);
      renderAt(clamped);
      syncUi(clamped);
      return clamped;
    },
    [renderAt, syncUi, syncMixAudio],
  );

  const persistPlayhead = useCallback(() => {
    const ms = playheadRef.current;
    try {
      if (shouldForgetPlayhead(ms, projectRef.current.duration_ms))
        window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, String(Math.round(ms)));
    } catch {
      return;
    }
  }, [storageKey]);

  const stopReverse = useCallback(() => {
    cancelAnimationFrame(reverseRafRef.current);
    reverseRafRef.current = 0;
  }, []);

  const playbackRate = useCallback((speed = projectRef.current.trim.speed) => {
    const base = holdRef.current.active ? HOLD_RATE : speed;
    const s = shuttleRef.current;
    return s.dir > 0 ? base * s.rate : base;
  }, []);

  const togglePlay = useCallback(() => {
    stopReverse();
    shuttleRef.current = IDLE_SHUTTLE;
    const { trim } = projectRef.current;
    if (!playingRef.current && playheadRef.current >= trim.end_ms - 30) seekTo(trim.start_ms);
    setPlayingBoth(!playingRef.current);
  }, [seekTo, setPlayingBoth, stopReverse]);

  const applyMediaRate = useCallback(
    (speed = projectRef.current.trim.speed) => {
      const rate = playbackRate(speed);
      const vid = videoRef.current;
      if (vid) {
        vid.playbackRate = rate;
        vid.volume = volumeRef.current;
        vid.muted = mutedRef.current || mixActiveRef.current || voiceMuteRef.current;
      }
      eachMonitor(monitorVideosRef.current, (mv) => {
        mv.playbackRate = rate;
        mv.muted = true;
      });
      const mix = mixAudioRef.current;
      if (mix) {
        mix.playbackRate = rate / Math.max(0.25, speed);
        mix.volume = volumeRef.current;
        mix.muted = mutedRef.current || !mixActiveRef.current || voiceMuteRef.current;
      }
    },
    [playbackRate],
  );

  const setVoiceMute = useCallback(
    (on: boolean) => {
      voiceMuteRef.current = on;
      applyMediaRate();
    },
    [applyMediaRate],
  );

  const stepFrames = useCallback(
    (frames: number) => {
      stopReverse();
      shuttleRef.current = IDLE_SHUTTLE;
      if (playingRef.current) setPlayingBoth(false);
      const p = projectRef.current;
      return seekTo(frameStepTarget(playheadRef.current, frames, p.fps));
    },
    [seekTo, setPlayingBoth, stopReverse],
  );

  const runReverse = useCallback(() => {
    if (reverseRafRef.current) return;
    let last = performance.now();
    const step = (now: number) => {
      const s = shuttleRef.current;
      const { trim } = projectRef.current;
      if (s.dir >= 0 || scrubRef.current) {
        reverseRafRef.current = 0;
        if (s.dir < 0) shuttleRef.current = IDLE_SHUTTLE;
        return;
      }
      const dt = Math.min(64, now - last);
      last = now;
      const wanted = reverseTarget(playheadRef.current - dt * s.rate * trim.speed, trim.cuts);
      const landed = seekTo(Math.max(trim.start_ms, wanted));
      if (landed <= trim.start_ms) {
        shuttleRef.current = IDLE_SHUTTLE;
        reverseRafRef.current = 0;
        return;
      }
      reverseRafRef.current = requestAnimationFrame(step);
    };
    reverseRafRef.current = requestAnimationFrame(step);
  }, [seekTo]);

  const shuttle = useCallback(
    (dir: -1 | 0 | 1): ShuttleState => {
      if (dir === 0) {
        stopReverse();
        shuttleRef.current = IDLE_SHUTTLE;
        applyMediaRate();
        setPlayingBoth(false);
        return IDLE_SHUTTLE;
      }
      const wasForward = shuttleRef.current.dir > 0 && playingRef.current;
      const next = nextShuttle(
        wasForward || shuttleRef.current.dir < 0 ? shuttleRef.current : IDLE_SHUTTLE,
        dir,
        SHUTTLE_MAX,
      );
      shuttleRef.current = next;
      if (dir > 0) {
        stopReverse();
        const { trim } = projectRef.current;
        if (!playingRef.current && playheadRef.current >= trim.end_ms - 30) seekTo(trim.start_ms);
        applyMediaRate();
        if (!playingRef.current) setPlayingBoth(true);
        return next;
      }
      if (playingRef.current) setPlayingBoth(false);
      runReverse();
      return next;
    },
    [applyMediaRate, runReverse, seekTo, setPlayingBoth, stopReverse],
  );

  const isMoving = useCallback(() => playingRef.current || shuttleRef.current.dir < 0, []);

  const beginHold = useCallback(
    (source: HoldSource) => {
      if (holdRef.current.active) return;
      holdRef.current = { active: true, wasPlaying: playingRef.current, source };
      setHoldFast(true);
      applyMediaRate();
      if (!playingRef.current) setPlayingBoth(true);
    },
    [applyMediaRate, setPlayingBoth],
  );

  const endHold = useCallback(() => {
    const h = holdRef.current;
    if (!h.active) return;
    holdRef.current = IDLE_HOLD;
    setHoldFast(false);
    applyMediaRate();
    setPlayingBoth(h.wasPlaying);
  }, [applyMediaRate, setPlayingBoth]);

  const holdSource = useCallback(() => holdRef.current.source, []);

  const setVolumeBoth = useCallback(
    (v: number, unmute = true) => {
      const nv = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
      volumeRef.current = nv;
      setVolume(nv);
      if (unmute && mutedRef.current) {
        mutedRef.current = false;
        setMuted(false);
      }
      applyMediaRate();
      return nv;
    },
    [applyMediaRate],
  );

  const currentVolume = useCallback(() => volumeRef.current, []);

  const toggleMute = useCallback(() => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    applyMediaRate();
    flashOsd(mutedRef.current ? "Muted" : `Volume ${Math.round(volumeRef.current * 100)}%`);
  }, [applyMediaRate, flashOsd]);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  }, []);

  const togglePip = useCallback(async () => {
    const pv = pipVideoRef.current;
    const canvas = canvasRef.current;
    if (!pv || !canvas || !document.pictureInPictureEnabled) {
      flashOsd("Picture in picture isn’t available here");
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      pv.srcObject = canvas.captureStream(60);
      await pv.play();
      await pv.requestPictureInPicture();
    } catch {
      flashOsd("Picture in picture isn’t available here");
    }
  }, [flashOsd]);

  const stopAtEnd = useCallback(
    (endMs: number) => {
      playheadRef.current = endMs;
      renderAt(endMs);
      syncUi(endMs);
      holdRef.current = IDLE_HOLD;
      shuttleRef.current = IDLE_SHUTTLE;
      setHoldFast(false);
      setPlayingBoth(false);
    },
    [renderAt, syncUi, setPlayingBoth],
  );

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    mixActiveRef.current = Boolean(mixAudioSrc);
    aimRef.current = aimActive;
  }, [mixAudioSrc, aimActive]);

  useEffect(() => {
    syncUi(playheadRef.current);
  }, [syncUi]);

  useEffect(() => {
    if (playingRef.current) return;
    drawFrame(project, aimActive, playheadRef.current);
  }, [project, aimActive, drawFrame]);

  useEffect(() => {
    applyMediaRate();
    const vid = videoRef.current;
    const mix = mixAudioSrc ? mixAudioRef.current : null;
    const monitors = monitorVideosRef.current;
    if (!playing) {
      vid?.pause();
      mix?.pause();
      eachMonitor(monitors, (mv) => mv.pause());
      return;
    }
    const at = playheadRef.current;
    if (vid) {
      alignMedia(vid, at, 120);
      playQuietly(vid);
    }
    if (mix) {
      syncMixAudio(at);
      playQuietly(mix);
    }
    eachMonitor(monitors, (mv) => {
      alignMedia(mv, at, 120);
      playQuietly(mv);
    });
  }, [playing, mixAudioSrc, applyMediaRate, syncMixAudio]);

  useEffect(() => {
    if (!playing) {
      renderAt(playheadRef.current);
      return;
    }
    const vid = videoRef.current;
    let cancel: (() => void) | null = null;
    let last = performance.now();
    const tick: FrameTick = (now, presentedMs) => {
      const p = projectRef.current;
      const rate = playbackRate(p.trim.speed);
      const next = nextFrameMs(
        p,
        videoRef.current,
        playheadRef.current,
        now - last,
        rate,
        presentedMs,
      );
      last = now;
      if (next >= p.trim.end_ms) {
        stopAtEnd(p.trim.end_ms);
        return;
      }
      playheadRef.current = next;
      syncMixAudio(next);
      eachMonitor(monitorVideosRef.current, (mv) => {
        if (mv.readyState >= 1) alignMedia(mv, next, 150);
      });
      renderAt(next);
      syncUi(next);
      schedule();
    };
    function schedule() {
      cancel = scheduleFrame(videoRef.current, projectRef.current.demo_mode, tick);
    }
    const wake = () => {
      cancel?.();
      schedule();
    };
    schedule();
    vid?.addEventListener("pause", wake);
    vid?.addEventListener("ended", wake);
    vid?.addEventListener("seeking", wake);
    return () => {
      cancel?.();
      vid?.removeEventListener("pause", wake);
      vid?.removeEventListener("ended", wake);
      vid?.removeEventListener("seeking", wake);
    };
  }, [playing, renderAt, syncUi, syncMixAudio, stopAtEnd, playbackRate]);

  useEffect(() => stopReverse, [stopReverse]);

  const speed = project.trim.speed;
  useEffect(() => {
    applyMediaRate(speed);
  }, [speed, applyMediaRate]);

  useEffect(() => {
    const pv = pipVideoRef.current;
    const onHide = () => persistPlayhead();
    const onLeavePip = () => releasePipStream(pv);
    window.addEventListener("pagehide", onHide);
    pv?.addEventListener("leavepictureinpicture", onLeavePip);
    return () => {
      window.removeEventListener("pagehide", onHide);
      pv?.removeEventListener("leavepictureinpicture", onLeavePip);
      persistPlayhead();
      const inPip = Boolean(pv) && document.pictureInPictureElement === pv;
      releasePipStream(pv);
      if (inPip) void document.exitPictureInPicture().catch(() => undefined);
    };
  }, [persistPlayhead]);

  return {
    playing,
    holdFast,
    volume,
    muted,
    osd,
    showSpinner: buffering.on,
    markBuffering: buffering.arm,
    clearBuffering: buffering.clear,
    projectRef,
    playheadRef,
    playingRef,
    aimRef,
    trackWidthRef,
    tlZoomRef,
    scrubRef,
    stageRef,
    canvasRef,
    videoRef,
    mixAudioRef,
    webcamVideoRef,
    pipVideoRef,
    monitorVideosRef,
    tlScrollRef,
    playheadElRef,
    timecodeElRef,
    chapterElRef,
    flashOsd,
    renderAt,
    syncUi,
    syncMixAudio,
    setPlayingBoth,
    seekTo,
    togglePlay,
    stepFrames,
    shuttle,
    isMoving,
    applyMediaRate,
    setVoiceMute,
    beginHold,
    endHold,
    holdSource,
    setVolumeBoth,
    currentVolume,
    toggleMute,
    toggleFullscreen,
    togglePip,
  };
}

export type VideoPlayer = ReturnType<typeof useVideoPlayer>;
