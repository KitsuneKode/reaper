import {
  ArrowLeft,
  Crosshair,
  Maximize2,
  Mic,
  Monitor,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RulerCropper } from "../components/RulerCropper";
import { Mark, Segmented, SliderField, Spinner, SwitchRow, ValueBadge } from "../components/ui";
import { drawDemoStudioFrame } from "../lib/artwork";
import {
  analyzeVideoRemote,
  exportVideoRemote,
  fetchCameras,
  fetchProjectPeaks,
  mediaUrl,
  renderAudioMixRemote,
} from "../lib/bridge";
import {
  DEFAULT_MONITOR_TRANSITION_MS,
  hasMonitorTransitions,
  sortedSwitches,
} from "../lib/monitorTransition";
import { BACKDROP_PRESETS, backdropCss, backdropOf, DEMO_SILENCES } from "../lib/presets";
import {
  chapterTitleAt,
  editSegments,
  formatDuration,
  formatTimecode,
  skipCutAt,
  sourceToMixMs,
} from "../lib/spring";
import {
  type AudioMixConfig,
  type CameraInventory,
  DEFAULT_AUDIO_MIX,
  DEFAULT_WEBCAM,
  type EasingStyle,
  type ExportPreset,
  type TransitionStyle,
  type VideoProject,
  type WebcamConfig,
  type WebcamShape,
  type ZoomKeyframe,
} from "../lib/types";
import { drawVideoComposite, outputGeometry, webcamRectAt } from "./composite";

interface VideoEditorProps {
  project: VideoProject;
  onChange: (next: VideoProject) => void;
  onFlushSave?: (id: string) => Promise<number | undefined>;
  onBack: () => void;
}

type InspectorTab = "canvas" | "motion" | "audio" | "camera";

const HOLD_MS = 220;
const TAP_SLOP_PX = 4;
const SKIP_MS = 5000;
const HOVER_W = 208;
const FILM_FRAMES = 24;
const FILM_TRACK_H = 52;
const WAVE_H = 12;
const TL_ZOOM_MIN = 1;
const TL_ZOOM_MAX = 4;
const SPEEDS = [1, 1.25, 1.5, 2];
const COMPACT_QUERY = "(max-width: 1023px)";

const EXPORT_PRESETS: { value: ExportPreset; label: string }[] = [
  { value: "share", label: "Share · 1080p" },
  { value: "sharp", label: "Sharp · source" },
  { value: "showcase", label: "Showcase · high bitrate" },
  { value: "gif", label: "GIF" },
];

const TRANSITION_LABEL: Record<TransitionStyle, string> = {
  cut: "Cut",
  fade: "Fade",
  dissolve: "Dissolve",
  "zoom-punch": "Punch",
};

const INSPECTOR_TABS: { value: InspectorTab; label: string }[] = [
  { value: "canvas", label: "Canvas" },
  { value: "motion", label: "Motion" },
  { value: "audio", label: "Audio" },
  { value: "camera", label: "Camera" },
];

function isInspectorTab(v: unknown): v is InspectorTab {
  return v === "canvas" || v === "motion" || v === "audio" || v === "camera";
}

function InspectorGroup({
  title,
  aside,
  children,
  disabled,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <section
      className={`insp-group ${disabled ? "is-off" : ""}`}
      aria-label={title}
      data-disabled={disabled ? "true" : undefined}
    >
      <div className="insp-head">
        <h3>{title}</h3>
        {aside}
      </div>
      <div className="insp-body">{children}</div>
    </section>
  );
}

function readPref<T>(key: string, valid: (v: unknown) => v is T, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

const isBool = (v: unknown): v is boolean => typeof v === "boolean";

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function demoPeaks(durationMs: number, n = 480): number[] {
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

async function decodePeaks(url: string, signal: AbortSignal, n = 600): Promise<number[] | null> {
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  const ctx = new AC();
  try {
    const audio = await ctx.decodeAudioData(buf);
    const data = audio.getChannelData(0);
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
  } finally {
    void ctx.close();
  }
}

function tickStep(durationMs: number, widthPx: number): { minor: number; major: number } {
  const steps = [250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000];
  const pxPerMs = widthPx / Math.max(1, durationMs);
  const minor = steps.find((s) => s * pxPerMs >= 9) ?? 300000;
  const major = steps.find((s) => s >= minor * 4 && s * pxPerMs >= 64) ?? minor * 5;
  return { minor, major };
}

function rulerLabel(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function peakIn(peaks: number[], a: number, b: number): number {
  const ia = Math.max(0, Math.floor(a * peaks.length));
  const ib = Math.min(peaks.length, Math.max(ia + 1, Math.floor(b * peaks.length)));
  let m = 0;
  for (let j = ia; j < ib; j++) m = Math.max(m, peaks[j] ?? 0);
  return m;
}

function fileName(path: string | null | undefined): string {
  if (!path) return "";
  return path.split("/").pop() ?? path;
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
  const grab = (): string | null => {
    try {
      return canvas.toDataURL("image/jpeg", 0.72);
    } catch {
      return null;
    }
  };
  const v = document.createElement("video");
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = videoSrc;
  const seek = (t: number) =>
    new Promise<boolean>((resolve) => {
      const finish = (ok: boolean) => {
        window.clearTimeout(timer);
        v.removeEventListener("seeked", onSeeked);
        v.removeEventListener("error", onError);
        resolve(ok);
      };
      const onSeeked = () => finish(true);
      const onError = () => finish(false);
      const timer = window.setTimeout(() => finish(false), 4000);
      v.addEventListener("seeked", onSeeked);
      v.addEventListener("error", onError);
      v.currentTime = t / 1000;
    });
  try {
    await new Promise<void>((resolve) => {
      if (v.readyState >= 1) {
        resolve();
        return;
      }
      v.addEventListener("loadeddata", () => resolve(), { once: true });
      v.addEventListener("error", () => resolve(), { once: true });
    });
    const out: string[] = [];
    for (const t of times) {
      if (signal.aborted) return [];
      const ok = await seek(t);
      if (signal.aborted) return [];
      if (!ok || v.videoWidth === 0) continue;
      ctx.drawImage(v, 0, 0, tw, th);
      const url = grab();
      if (!url) break;
      out.push(url);
    }
    return out;
  } finally {
    v.src = "";
    v.load();
  }
}

export function VideoEditor({ project, onChange, onFlushSave, onBack }: VideoEditorProps) {
  const storageKey = `reaper:playhead:${project.id}`;
  const initialPlayhead = useMemo(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw === null ? NaN : Number(raw);
      if (
        Number.isFinite(parsed) &&
        parsed >= project.trim.start_ms &&
        parsed < project.trim.end_ms
      )
        return parsed;
    } catch {
      return project.trim.start_ms;
    }
    return project.demo_mode ? 1200 : project.trim.start_ms;
  }, [storageKey, project.trim.start_ms, project.trim.end_ms, project.demo_mode]);

  const [playing, setPlaying] = useState(false);
  const [holdFast, setHoldFast] = useState(false);
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null);
  const [aimMode, setAimMode] = useState(false);
  const [exportPreset, setExportPreset] = useState<ExportPreset>("sharp");
  const [exporting, setExporting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [mixingAudio, setMixingAudio] = useState(false);
  const [mixRev, setMixRev] = useState(0);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [liveCamActive, setLiveCamActive] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [osd, setOsd] = useState<string | null>(null);
  const [showSpinner, setShowSpinner] = useState(false);
  const [cameraInv, setCameraInv] = useState<CameraInventory | null>(null);
  const [browserCams, setBrowserCams] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamId, setSelectedCamId] = useState("");
  const [peaks, setPeaks] = useState<number[] | null>(() =>
    project.demo_mode ? demoPeaks(project.duration_ms) : null,
  );
  const [trackWidth, setTrackWidth] = useState(800);
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    readPref("reaper:editor:inspector", isBool, true),
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(() =>
    readPref("reaper:editor:tab", isInspectorTab, "canvas"),
  );
  const [compact, setCompact] = useState(() =>
    typeof window.matchMedia === "function" ? window.matchMedia(COMPACT_QUERY).matches : false,
  );
  const [tlZoom, setTlZoom] = useState(1);
  const [frames, setFrames] = useState<string[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const projectRef = useRef(project);
  const playheadRef = useRef(initialPlayhead);
  const playingRef = useRef(false);
  const aimRef = useRef(false);
  const selectedZoomIdRef = useRef<string | null>(null);
  const holdRef = useRef<{
    active: boolean;
    wasPlaying: boolean;
    source: "space" | "pointer" | null;
  }>({ active: false, wasPlaying: false, source: null });
  const volumeRef = useRef(0.9);
  const mutedRef = useRef(false);
  const spaceDownRef = useRef(false);
  const pointerTimerRef = useRef<number | null>(null);
  const pointerRef = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
    moved: boolean;
    webcam: { dx: number; dy: number } | null;
  } | null>(null);
  const seekRunRef = useRef<{ dir: number; startMs: number; at: number }>({
    dir: 0,
    startMs: 0,
    at: 0,
  });
  const lastArrowRef = useRef(0);
  const osdTimerRef = useRef<number | null>(null);
  const noteTimerRef = useRef<number | null>(null);
  const spinnerTimerRef = useRef<number | null>(null);
  const trackWidthRef = useRef(800);
  const tlZoomRef = useRef(1);
  const recenterRef = useRef(false);
  const chapterRef = useRef<string | null>(null);
  const scrubRef = useRef<{ id: number; wasPlaying: boolean } | null>(null);
  const trimDragRef = useRef<{ id: number; side: "start" | "end" } | null>(null);
  const hoverRafRef = useRef(0);
  const hoverMsRef = useRef(0);
  const undoStackRef = useRef<VideoProject[]>([]);
  const redoStackRef = useRef<VideoProject[]>([]);
  const lastUndoAtRef = useRef(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mixAudioRef = useRef<HTMLAudioElement>(null);
  const mixActiveRef = useRef(false);
  const hoverVideoRef = useRef<HTMLVideoElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  const monitorVideosRef = useRef<Record<string, HTMLVideoElement | null>>({});
  const liveStreamRef = useRef<MediaStream | null>(null);
  const tlPanelRef = useRef<HTMLDivElement>(null);
  const tlScrollRef = useRef<HTMLDivElement>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const playheadElRef = useRef<HTMLDivElement>(null);
  const timecodeElRef = useRef<HTMLSpanElement>(null);
  const chapterElRef = useRef<HTMLSpanElement>(null);
  const hoverCardRef = useRef<HTMLDivElement>(null);
  const hoverCanvasRef = useRef<HTMLCanvasElement>(null);
  const hoverTimeRef = useRef<HTMLSpanElement>(null);
  const hoverTitleRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    projectRef.current = project;
    selectedZoomIdRef.current = selectedZoomId;
  }, [project, selectedZoomId]);

  const webcam: WebcamConfig = project.webcam ?? DEFAULT_WEBCAM;
  const audioMix: AudioMixConfig = project.audio_mix ?? DEFAULT_AUDIO_MIX;
  const transition: TransitionStyle = project.transition ?? "cut";
  const selectedZoom = project.zooms.find((z) => z.id === selectedZoomId) ?? null;
  const videoSrc = project.demo_mode ? null : mediaUrl(project.proxy_path || project.video_path);
  const webcamFileSrc = mediaUrl(project.webcam_path);
  const mixAudioUrl = project.demo_mode ? null : mediaUrl(project.preview_audio_path);
  const mixAudioSrc = mixAudioUrl
    ? `${mixAudioUrl}${mixAudioUrl.includes("?") ? "&" : "?"}rev=${mixRev}`
    : null;
  const geo = outputGeometry(project);
  const totalDur = Math.max(1, project.duration_ms);
  const inspectorVisible = compact || inspectorOpen;
  const multiMonitor = hasMonitorTransitions(project);
  const monitorTracks = multiMonitor ? (project.monitor_tracks ?? []) : [];
  const monitorSwitches = multiMonitor ? sortedSwitches(project) : [];
  const monitorTransitionMs = project.monitor_transition_ms ?? DEFAULT_MONITOR_TRANSITION_MS;
  const isAimActive = aimMode && Boolean(selectedZoom);
  useEffect(() => {
    mixActiveRef.current = Boolean(mixAudioSrc);
    aimRef.current = isAimActive;
  }, [mixAudioSrc, isAimActive]);

  const flashOsd = useCallback((msg: string) => {
    setOsd(msg);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => setOsd(null), 900);
  }, []);

  const showNote = useCallback((text: string, error = false) => {
    setNote({ text, error });
    if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
    noteTimerRef.current = window.setTimeout(() => setNote(null), error ? 6000 : 4000);
  }, []);

  const renderAt = useCallback((ms: number) => {
    const c = canvasRef.current;
    if (!c || c.width === 0) return;
    const p = projectRef.current;
    drawVideoComposite(c, aimRef.current ? { ...p, zooms: [] } : p, ms, {
      video: videoRef.current,
      webcam: webcamVideoRef.current,
      monitors: monitorVideosRef.current,
    });
  }, []);

  const syncUi = useCallback((ms: number) => {
    const p = projectRef.current;
    const dur = Math.max(1, p.duration_ms);
    const x = (ms / dur) * trackWidthRef.current;
    const sc = tlScrollRef.current;
    if (sc && tlZoomRef.current > 1 && playingRef.current && !scrubRef.current) {
      const view = sc.clientWidth;
      const left = sc.scrollLeft;
      if (x < left || x > left + view - 48) sc.scrollLeft = Math.max(0, x - 48);
    }
    if (playheadElRef.current) playheadElRef.current.style.transform = `translate3d(${x}px,0,0)`;
    if (timecodeElRef.current) timecodeElRef.current.textContent = formatTimecode(ms);
    const ch = chapterTitleAt(ms, p.chapters, p.zooms);
    if (ch !== chapterRef.current) {
      chapterRef.current = ch;
      if (chapterElRef.current) chapterElRef.current.textContent = ch ?? "";
    }
  }, []);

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
      const p = projectRef.current;
      let clamped = Math.max(p.trim.start_ms, Math.min(p.trim.end_ms, ms));
      clamped = skipCutAt(clamped, p.trim.cuts);
      playheadRef.current = clamped;
      const vid = videoRef.current;
      if (vid && vid.readyState >= 1) vid.currentTime = clamped / 1000;
      for (const mv of Object.values(monitorVideosRef.current)) {
        if (mv && mv.readyState >= 1) mv.currentTime = clamped / 1000;
      }
      syncMixAudio(clamped, true);
      renderAt(clamped);
      syncUi(clamped);
      return clamped;
    },
    [renderAt, syncUi, syncMixAudio],
  );

  const persistPlayhead = useCallback(() => {
    const p = projectRef.current;
    const ms = playheadRef.current;
    try {
      if (ms > p.duration_ms * 0.96 || ms < 500) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, String(Math.round(ms)));
    } catch {
      return;
    }
  }, [storageKey]);

  const togglePlay = useCallback(() => {
    if (!playingRef.current && playheadRef.current >= projectRef.current.trim.end_ms - 30) {
      seekTo(projectRef.current.trim.start_ms);
    }
    setPlayingBoth(!playingRef.current);
  }, [seekTo, setPlayingBoth]);

  const applyMediaRate = useCallback(() => {
    const rate = holdRef.current.active ? 2 : projectRef.current.trim.speed;
    const vid = videoRef.current;
    if (vid) {
      vid.playbackRate = rate;
      vid.volume = volumeRef.current;
      vid.muted = mutedRef.current || mixActiveRef.current;
    }
    for (const mv of Object.values(monitorVideosRef.current)) {
      if (!mv) continue;
      mv.playbackRate = rate;
      mv.muted = true;
    }
    const mix = mixAudioRef.current;
    if (mix) {
      mix.playbackRate = rate / Math.max(0.25, projectRef.current.trim.speed);
      mix.volume = volumeRef.current;
      mix.muted = mutedRef.current || !mixActiveRef.current;
    }
  }, []);

  const beginHold = useCallback(
    (source: "space" | "pointer") => {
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
    holdRef.current = { active: false, wasPlaying: false, source: null };
    setHoldFast(false);
    applyMediaRate();
    setPlayingBoth(h.wasPlaying);
  }, [applyMediaRate, setPlayingBoth]);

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
      const stream = canvas.captureStream(60);
      pv.srcObject = stream;
      await pv.play();
      await pv.requestPictureInPicture();
    } catch {
      flashOsd("Picture in picture isn’t available here");
    }
  }, [flashOsd]);

  useEffect(() => {
    void fetchCameras().then(setCameraInv);
    navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((list) => setBrowserCams(list.filter((d) => d.kind === "videoinput")))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(COMPACT_QUERY);
    const onMediaChange = () => setCompact(mq.matches);
    mq.addEventListener("change", onMediaChange);
    return () => mq.removeEventListener("change", onMediaChange);
  }, []);

  useEffect(() => writePref("reaper:editor:inspector", inspectorOpen), [inspectorOpen]);
  useEffect(() => writePref("reaper:editor:tab", inspectorTab), [inspectorTab]);

  useEffect(() => {
    if (project.demo_mode || !videoSrc) return;
    const ac = new AbortController();
    void fetchProjectPeaks(project.id).then((cached) => {
      if (ac.signal.aborted) return;
      if (cached && cached.length > 0) {
        setPeaks(cached);
        return;
      }
      if (project.duration_ms > 10 * 60 * 1000) return;
      decodePeaks(videoSrc, ac.signal)
        .then((p) => {
          if (!ac.signal.aborted && p) setPeaks(p);
        })
        .catch(() => undefined);
    });
    return () => ac.abort();
  }, [project.id, videoSrc, project.demo_mode, project.duration_ms]);

  useEffect(() => {
    const aspect = Math.max(0.25, Math.min(4, project.width / Math.max(1, project.height)));
    const th = 72;
    const tw = Math.round(th * aspect);
    const dur = Math.max(1, project.duration_ms);
    const times = Array.from({ length: FILM_FRAMES }, (_, i) => ((i + 0.5) / FILM_FRAMES) * dur);
    if (project.demo_mode) {
      const canvas = document.createElement("canvas");
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      let active = true;
      const out: string[] = [];
      for (const t of times) {
        drawDemoStudioFrame(ctx, tw, th, t);
        try {
          out.push(canvas.toDataURL("image/jpeg", 0.72));
        } catch {
          break;
        }
      }
      queueMicrotask(() => {
        if (active) setFrames(out);
      });
      return () => {
        active = false;
      };
    }
    if (!videoSrc) return;
    const ac = new AbortController();
    void extractVideoFilmstrip(videoSrc, times, tw, th, ac.signal).then((out) => {
      if (!ac.signal.aborted && out.length > 0) setFrames(out);
    });
    return () => ac.abort();
  }, [videoSrc, project.demo_mode, project.duration_ms, project.width, project.height]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const r = stage.getBoundingClientRect();
      const inset = document.fullscreenElement === stage ? 0 : r.width < 520 ? 20 : 48;
      const availW = Math.max(40, r.width - inset);
      const availH = Math.max(40, r.height - inset);
      const aspect = geo.outW / geo.outH;
      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }
      setCanvasBox({ w: Math.floor(w), h: Math.floor(h) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [geo.outW, geo.outH]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || canvasBox.w === 0) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    c.width = Math.min(geo.outW, Math.round(canvasBox.w * dpr));
    c.height = Math.round((c.width * geo.outH) / geo.outW);
    renderAt(playheadRef.current);
  }, [canvasBox, geo.outW, geo.outH, renderAt]);

  useLayoutEffect(() => {
    const el = tracksRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w <= 0) return;
      trackWidthRef.current = w;
      setTrackWidth(w);
      const sc = tlScrollRef.current;
      if (recenterRef.current && sc) {
        recenterRef.current = false;
        const x = (playheadRef.current / Math.max(1, projectRef.current.duration_ms)) * w;
        sc.scrollLeft = Math.max(0, x - sc.clientWidth / 2);
      }
      syncUi(playheadRef.current);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncUi]);

  useEffect(() => {
    renderAt(playheadRef.current);
    syncUi(playheadRef.current);
  }, [renderAt, syncUi]);

  useEffect(() => {
    applyMediaRate();
    const vid = videoRef.current;
    const mix = mixAudioSrc ? mixAudioRef.current : null;
    if (playing) {
      if (vid) {
        if (Math.abs(vid.currentTime * 1000 - playheadRef.current) > 120)
          vid.currentTime = playheadRef.current / 1000;
        void vid.play().catch(() => undefined);
      }
      if (mix) {
        syncMixAudio(playheadRef.current);
        void mix.play().catch(() => undefined);
      }
      for (const mv of Object.values(monitorVideosRef.current)) {
        if (!mv) continue;
        if (Math.abs(mv.currentTime * 1000 - playheadRef.current) > 120)
          mv.currentTime = playheadRef.current / 1000;
        void mv.play().catch(() => undefined);
      }
    } else {
      vid?.pause();
      mix?.pause();
      for (const mv of Object.values(monitorVideosRef.current)) mv?.pause();
    }
  }, [playing, mixAudioSrc, applyMediaRate, syncMixAudio]);

  useEffect(() => {
    if (!playing) {
      renderAt(playheadRef.current);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const p = projectRef.current;
      const vid = videoRef.current;
      const speed = holdRef.current.active ? 2 : p.trim.speed;
      let next = playheadRef.current;
      if (vid && !p.demo_mode && vid.readyState >= 2) {
        next = vid.currentTime * 1000;
        const skipped = skipCutAt(next, p.trim.cuts);
        if (skipped !== next) {
          next = skipped;
          vid.currentTime = next / 1000;
        }
      } else {
        next = skipCutAt(next + Math.min(64, now - last) * speed, p.trim.cuts);
      }
      last = now;
      if (next >= p.trim.end_ms) {
        next = p.trim.end_ms;
        playheadRef.current = next;
        renderAt(next);
        syncUi(next);
        holdRef.current = { active: false, wasPlaying: false, source: null };
        setHoldFast(false);
        setPlayingBoth(false);
        return;
      }
      playheadRef.current = next;
      syncMixAudio(next);
      for (const mv of Object.values(monitorVideosRef.current)) {
        if (mv && mv.readyState >= 1 && Math.abs(mv.currentTime * 1000 - next) > 150)
          mv.currentTime = next / 1000;
      }
      renderAt(next);
      syncUi(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, renderAt, syncUi, setPlayingBoth, syncMixAudio]);

  const syncHistory = useCallback(() => {
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
  }, []);

  const updateProject = useCallback(
    (patch: Partial<VideoProject>) => {
      const cur = projectRef.current;
      const now = performance.now();
      if (now - lastUndoAtRef.current > 600) {
        undoStackRef.current.push(cur);
        if (undoStackRef.current.length > 60) undoStackRef.current.shift();
      }
      lastUndoAtRef.current = now;
      redoStackRef.current = [];
      const next = { ...cur, ...patch };
      if (
        patch.trim &&
        next.preview_audio_path &&
        JSON.stringify(editSegments(patch.trim)) !== JSON.stringify(editSegments(cur.trim))
      ) {
        next.preview_audio_path = null;
      }
      projectRef.current = next;
      onChange(next);
      syncHistory();
    },
    [onChange, syncHistory],
  );

  const undoEdit = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(projectRef.current);
    projectRef.current = prev;
    onChange(prev);
    syncHistory();
    flashOsd("Undo");
  }, [flashOsd, onChange, syncHistory]);

  const redoEdit = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(projectRef.current);
    projectRef.current = next;
    onChange(next);
    syncHistory();
    flashOsd("Redo");
  }, [flashOsd, onChange, syncHistory]);

  const addZoomAtPlayhead = useCallback(() => {
    const p = projectRef.current;
    const start = Math.max(p.trim.start_ms, Math.round(playheadRef.current));
    const end = Math.min(p.trim.end_ms, start + 2400);
    if (end - start < 600) {
      flashOsd("Too close to the end");
      return;
    }
    const z: ZoomKeyframe = {
      id: `zoom-${Date.now()}`,
      start_ms: start,
      end_ms: end,
      target_x: 0.5,
      target_y: 0.5,
      scale: 1.6,
      easing: "smooth",
      auto: false,
    };
    updateProject({ zooms: [...p.zooms, z].toSorted((a, b) => a.start_ms - b.start_ms) });
    setSelectedZoomId(z.id);
    setInspectorTab("motion");
    setAimMode(true);
    flashOsd("Zoom added");
  }, [flashOsd, updateProject]);

  const cutAtPlayhead = useCallback(() => {
    const p = projectRef.current;
    const t = Math.round(playheadRef.current);
    const end = Math.min(p.trim.end_ms, t + 600);
    if (end - t < 200) {
      flashOsd("Too close to the end");
      return;
    }
    const cutPair: [number, number] = [t, end];
    const nextCuts: [number, number][] = [...p.trim.cuts, cutPair].toSorted((a, b) => a[0] - b[0]);
    updateProject({ trim: { ...p.trim, cuts: nextCuts } });
    flashOsd("Cut inserted");
  }, [flashOsd, updateProject]);

  const deleteSelectedZoom = useCallback(() => {
    const id = selectedZoomIdRef.current;
    if (!id) return false;
    updateProject({ zooms: projectRef.current.zooms.filter((z) => z.id !== id) });
    setSelectedZoomId(null);
    setAimMode(false);
    flashOsd("Zoom removed");
    return true;
  }, [flashOsd, updateProject]);

  const setTrimPoint = useCallback(
    (side: "in" | "out") => {
      const p = projectRef.current;
      const t = Math.round(playheadRef.current);
      if (side === "in" && t < p.trim.end_ms - 400) {
        updateProject({ trim: { ...p.trim, start_ms: t } });
        flashOsd(`In ${formatTimecode(t)}`);
      } else if (side === "out" && t > p.trim.start_ms + 400) {
        updateProject({ trim: { ...p.trim, end_ms: t } });
        flashOsd(`Out ${formatTimecode(t)}`);
      }
    },
    [flashOsd, updateProject],
  );

  const setTimelineZoom = useCallback((z: number) => {
    const next = Math.max(TL_ZOOM_MIN, Math.min(TL_ZOOM_MAX, Math.round(z * 4) / 4));
    if (next === tlZoomRef.current) return;
    tlZoomRef.current = next;
    recenterRef.current = true;
    setTlZoom(next);
  }, []);

  useEffect(() => {
    let spaceTimer: ReturnType<typeof setTimeout> | undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (isTyping(e.target)) return;
        if (e.code === "KeyZ") {
          e.preventDefault();
          if (e.shiftKey) redoEdit();
          else undoEdit();
          return;
        }
        if (e.code === "KeyY") {
          e.preventDefault();
          redoEdit();
          return;
        }
        return;
      }
      if (e.altKey) return;
      if (isTyping(e.target)) return;
      const inGroup = Boolean((e.target as HTMLElement | null)?.closest?.('[role="radiogroup"]'));

      if (e.code === "Space") {
        e.preventDefault();
        if (e.repeat || spaceDownRef.current) return;
        spaceDownRef.current = true;
        spaceTimer = setTimeout(() => {
          spaceTimer = undefined;
          beginHold("space");
        }, HOLD_MS);
        return;
      }
      if ((e.code === "ArrowLeft" || e.code === "ArrowRight") && !inGroup) {
        e.preventDefault();
        const now = performance.now();
        if (e.repeat && now - lastArrowRef.current < 160) return;
        lastArrowRef.current = now;
        const dir = e.code === "ArrowRight" ? 1 : -1;
        const run = seekRunRef.current;
        if (run.dir !== dir || now - run.at > 1000)
          seekRunRef.current = { dir, startMs: playheadRef.current, at: now };
        else seekRunRef.current.at = now;
        const landed = seekTo(playheadRef.current + dir * SKIP_MS);
        const delta = Math.round((landed - seekRunRef.current.startMs) / 1000);
        flashOsd(`${delta >= 0 ? "+" : "−"}${Math.abs(delta)}s`);
        return;
      }
      if ((e.code === "ArrowUp" || e.code === "ArrowDown") && !inGroup) {
        e.preventDefault();
        const nv = setVolumeBoth(volumeRef.current + (e.code === "ArrowUp" ? 0.05 : -0.05));
        flashOsd(`Volume ${Math.round(nv * 100)}%`);
        return;
      }
      if (e.repeat) return;
      switch (e.code) {
        case "KeyJ": {
          e.preventDefault();
          seekTo(playheadRef.current - 1000);
          flashOsd("−1s");
          return;
        }
        case "KeyK":
          e.preventDefault();
          togglePlay();
          return;
        case "KeyL": {
          e.preventDefault();
          seekTo(playheadRef.current + 1000);
          flashOsd("+1s");
          return;
        }
        case "KeyI": {
          e.preventDefault();
          if (e.shiftKey) void togglePip();
          else setTrimPoint("in");
          return;
        }
        case "KeyO": {
          e.preventDefault();
          setTrimPoint("out");
          return;
        }
        case "KeyS": {
          e.preventDefault();
          cutAtPlayhead();
          return;
        }
        case "KeyZ": {
          e.preventDefault();
          addZoomAtPlayhead();
          return;
        }
        case "Delete":
        case "Backspace": {
          if (!selectedZoomIdRef.current) return;
          e.preventDefault();
          deleteSelectedZoom();
          return;
        }
        case "KeyM":
          e.preventDefault();
          toggleMute();
          return;
        case "KeyF":
          e.preventDefault();
          toggleFullscreen();
          return;
        case "Escape":
          if (document.fullscreenElement) return;
          if (aimRef.current) setAimMode(false);
          else setSelectedZoomId(null);
          return;
        default:
          return;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !spaceDownRef.current) return;
      e.preventDefault();
      spaceDownRef.current = false;
      if (spaceTimer !== undefined) {
        clearTimeout(spaceTimer);
        spaceTimer = undefined;
        togglePlay();
      } else if (holdRef.current.source === "space") {
        endHold();
      }
    };
    const onBlur = () => {
      spaceDownRef.current = false;
      clearTimeout(spaceTimer);
      if (pointerTimerRef.current) clearTimeout(pointerTimerRef.current);
      spaceTimer = undefined;
      pointerTimerRef.current = null;
      pointerRef.current = null;
      endHold();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      clearTimeout(spaceTimer);
    };
  }, [
    addZoomAtPlayhead,
    beginHold,
    cutAtPlayhead,
    deleteSelectedZoom,
    endHold,
    flashOsd,
    redoEdit,
    seekTo,
    setTrimPoint,
    setVolumeBoth,
    toggleFullscreen,
    toggleMute,
    togglePip,
    togglePlay,
    undoEdit,
  ]);

  useEffect(() => {
    const onHide = () => persistPlayhead();
    window.addEventListener("pagehide", onHide);
    const pv = pipVideoRef.current;
    const onLeavePip = () => {
      const s = pv?.srcObject as MediaStream | null;
      for (const t of s?.getTracks() ?? []) t.stop();
      if (pv) pv.srcObject = null;
    };
    pv?.addEventListener("leavepictureinpicture", onLeavePip);
    return () => {
      window.removeEventListener("pagehide", onHide);
      pv?.removeEventListener("leavepictureinpicture", onLeavePip);
      persistPlayhead();
      for (const t of liveStreamRef.current?.getTracks() ?? []) t.stop();
      if (document.pictureInPictureElement === pv)
        void document.exitPictureInPicture().catch(() => undefined);
      [osdTimerRef, noteTimerRef, spinnerTimerRef, pointerTimerRef].forEach((r) => {
        if (r.current) window.clearTimeout(r.current);
      });
      cancelAnimationFrame(hoverRafRef.current);
    };
  }, [persistPlayhead]);

  const updateAudioMix = (patch: Partial<AudioMixConfig>) =>
    updateProject({
      audio_mix: { ...(projectRef.current.audio_mix ?? DEFAULT_AUDIO_MIX), ...patch },
      preview_audio_path: null,
    });

  const handleRenderAudioMix = async () => {
    if (project.demo_mode || !project.video_path) {
      showNote("Studio Audio Mix applies to recorded clips.");
      return;
    }
    setMixingAudio(true);
    try {
      const res = await renderAudioMixRemote(project.id, audioMix);
      updateProject({ preview_audio_path: res.preview_audio_path });
      setMixRev((r) => r + 1);
      const lufsTxt = typeof res.lufs === "number" ? ` · ${res.lufs.toFixed(1)} LUFS` : "";
      showNote(`Studio audio mix ready${lufsTxt}`);
    } catch (err) {
      showNote(err instanceof Error ? err.message : "Audio mix failed", true);
    } finally {
      setMixingAudio(false);
    }
  };

  const updateWebcam = (patch: Partial<WebcamConfig>) =>
    updateProject({ webcam: { ...(projectRef.current.webcam ?? DEFAULT_WEBCAM), ...patch } });

  const toggleLiveCam = async (deviceIdOverride?: string) => {
    const targetId = deviceIdOverride ?? selectedCamId;
    if (liveCamActive && deviceIdOverride === undefined) {
      for (const t of liveStreamRef.current?.getTracks() ?? []) t.stop();
      liveStreamRef.current = null;
      if (webcamVideoRef.current) webcamVideoRef.current.srcObject = null;
      setLiveCamActive(false);
      renderAt(playheadRef.current);
      return;
    }
    try {
      for (const t of liveStreamRef.current?.getTracks() ?? []) t.stop();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: targetId
          ? { deviceId: { exact: targetId }, width: { ideal: 640 }, height: { ideal: 640 } }
          : { width: { ideal: 640 }, height: { ideal: 640 }, facingMode: "user" },
        audio: false,
      });
      liveStreamRef.current = stream;
      const wv = webcamVideoRef.current;
      if (wv) {
        wv.srcObject = stream;
        await wv.play().catch(() => undefined);
      }
      setLiveCamActive(true);
      if (!webcam.enabled) updateWebcam({ enabled: true });
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setBrowserCams(list.filter((d) => d.kind === "videoinput")))
        .catch(() => undefined);
    } catch (err) {
      showNote(
        err instanceof Error ? `Camera unavailable: ${err.message}` : "Camera unavailable",
        true,
      );
    }
  };

  const toOutput = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const g = outputGeometry(projectRef.current);
    return {
      ox: ((e.clientX - r.left) / r.width) * g.outW,
      oy: ((e.clientY - r.top) / r.height) * g.outH,
      g,
    };
  };

  const clearPointerTimer = () => {
    if (pointerTimerRef.current) window.clearTimeout(pointerTimerRef.current);
    pointerTimerRef.current = null;
  };

  const onCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const { ox, oy } = toOutput(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = webcamRectAt(projectRef.current, playheadRef.current);
    const onBubble =
      rect && ox >= rect.x && ox <= rect.x + rect.size && oy >= rect.y && oy <= rect.y + rect.size;
    pointerRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      moved: false,
      webcam:
        onBubble && rect
          ? { dx: ox - (rect.x + rect.size / 2), dy: oy - (rect.y + rect.size / 2) }
          : null,
    };
    if (!onBubble && !aimRef.current) {
      clearPointerTimer();
      pointerTimerRef.current = window.setTimeout(() => {
        pointerTimerRef.current = null;
        const pr = pointerRef.current;
        if (pr && !pr.moved) beginHold("pointer");
      }, HOLD_MS);
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pr = pointerRef.current;
    if (!pr || pr.id !== e.pointerId) return;
    if (!pr.moved && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > TAP_SLOP_PX) {
      pr.moved = true;
      clearPointerTimer();
    }
    if (pr.webcam && pr.moved) {
      const { ox, oy, g } = toOutput(e);
      updateWebcam({
        x: Math.max(0.05, Math.min(0.95, (ox - pr.webcam.dx) / g.outW)),
        y: Math.max(0.05, Math.min(0.95, (oy - pr.webcam.dy) / g.outH)),
      });
    }
  };

  const onCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pr = pointerRef.current;
    pointerRef.current = null;
    clearPointerTimer();
    if (!pr || pr.id !== e.pointerId) return;
    if (holdRef.current.active && holdRef.current.source === "pointer") {
      endHold();
      return;
    }
    const isTap = !pr.moved && performance.now() - pr.t < HOLD_MS;
    if (!isTap || pr.webcam) return;
    const zoom = projectRef.current.zooms.find((z) => z.id === selectedZoomId);
    if (aimRef.current && zoom) {
      const { ox, oy, g } = toOutput(e);
      const tx = Math.max(0, Math.min(1, (ox - g.pad) / g.frameW));
      const ty = Math.max(0, Math.min(1, (oy - g.pad) / g.frameH));
      updateProject({
        zooms: projectRef.current.zooms.map((z) =>
          z.id === zoom.id ? { ...z, target_x: tx, target_y: ty, auto: false } : z,
        ),
      });
      return;
    }
    togglePlay();
  };

  const onCanvasPointerCancel = () => {
    pointerRef.current = null;
    clearPointerTimer();
    if (holdRef.current.source === "pointer") endHold();
  };

  const msAtClientX = (clientX: number) => {
    const el = tracksRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))) * totalDur;
  };

  const drawHover = useCallback(() => {
    hoverRafRef.current = 0;
    const c = hoverCanvasRef.current;
    if (!c) return;
    const p = projectRef.current;
    const g = outputGeometry(p);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round((HOVER_W - 8) * dpr);
    const h = Math.round((w * g.outH) / g.outW);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
      c.style.width = `${HOVER_W - 8}px`;
      c.style.height = `${Math.round(h / dpr)}px`;
    }
    const hv = hoverVideoRef.current;
    if (hv && !p.demo_mode) {
      const target = hoverMsRef.current / 1000;
      if (Math.abs(hv.currentTime - target) > 0.05) {
        hv.currentTime = target;
        return;
      }
    }
    drawVideoComposite(c, p, hoverMsRef.current, { video: hv, webcam: webcamVideoRef.current });
  }, []);

  const showHover = (clientX: number) => {
    const panel = tlPanelRef.current;
    const card = hoverCardRef.current;
    if (!panel || !card) return;
    const pr = panel.getBoundingClientRect();
    const ms = msAtClientX(clientX);
    hoverMsRef.current = ms;
    const left = Math.max(6, Math.min(pr.width - HOVER_W - 6, clientX - pr.left - HOVER_W / 2));
    card.style.transform = `translate3d(${left}px,0,0)`;
    card.classList.add("is-visible");
    if (hoverTimeRef.current) hoverTimeRef.current.textContent = formatTimecode(ms);
    if (hoverTitleRef.current)
      hoverTitleRef.current.textContent = chapterTitleAt(ms, projectRef.current.chapters, []) ?? "";
    if (!hoverRafRef.current) hoverRafRef.current = requestAnimationFrame(drawHover);
  };

  const hideHover = () => hoverCardRef.current?.classList.remove("is-visible");

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubRef.current = { id: e.pointerId, wasPlaying: playingRef.current };
    if (playingRef.current) setPlayingBoth(false);
    hideHover();
    seekTo(msAtClientX(e.clientX));
  };

  const onTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubRef.current?.id === e.pointerId) {
      seekTo(msAtClientX(e.clientX));
      return;
    }
    if (e.pointerType === "mouse") showHover(e.clientX);
  };

  const onTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = scrubRef.current;
    if (!s || s.id !== e.pointerId) return;
    scrubRef.current = null;
    if (s.wasPlaying) setPlayingBoth(true);
  };

  const applyTrimEdge = (side: "start" | "end", ms: number) => {
    const p = projectRef.current;
    const t = Math.round(ms);
    if (side === "start") {
      const v = Math.max(0, Math.min(p.trim.end_ms - 400, t));
      if (v === p.trim.start_ms) return;
      updateProject({ trim: { ...p.trim, start_ms: v } });
      seekTo(v);
    } else {
      const v = Math.min(p.duration_ms, Math.max(p.trim.start_ms + 400, t));
      if (v === p.trim.end_ms) return;
      updateProject({ trim: { ...p.trim, end_ms: v } });
      seekTo(v);
    }
  };

  const onTrimPointerDown =
    (side: "start" | "end") => (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      trimDragRef.current = { id: e.pointerId, side };
      if (playingRef.current) setPlayingBoth(false);
    };

  const onTrimPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = trimDragRef.current;
    if (!d || d.id !== e.pointerId) return;
    applyTrimEdge(d.side, msAtClientX(e.clientX));
  };

  const onTrimPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (trimDragRef.current?.id === e.pointerId) trimDragRef.current = null;
  };

  const onTrimKeyDown = (side: "start" | "end") => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    const step = (e.shiftKey ? 1000 : 100) * (e.key === "ArrowRight" ? 1 : -1);
    const p = projectRef.current;
    applyTrimEdge(side, (side === "start" ? p.trim.start_ms : p.trim.end_ms) + step);
  };

  const handleSilences = async () => {
    if (project.demo_mode || !project.video_path) {
      updateProject({
        trim: { ...project.trim, cuts: DEMO_SILENCES.map(([a, b]) => [a, b] as [number, number]) },
      });
      return;
    }
    setAnalyzing(true);
    try {
      const rep = await analyzeVideoRemote(project.id, true);
      const cuts: [number, number][] = rep.cuts.map((c) => [c.start_ms, c.end_ms]);
      updateProject({
        trim: { ...projectRef.current.trim, cuts },
        chapters: projectRef.current.chapters?.length ? projectRef.current.chapters : rep.chapters,
      });
      if (cuts.length === 0) showNote("No pauses long enough to cut");
    } catch (err) {
      showNote(err instanceof Error ? err.message : "Couldn’t analyze the audio", true);
    } finally {
      setAnalyzing(false);
    }
  };

  const restoreCut = (idx: number) => {
    updateProject({
      trim: { ...project.trim, cuts: project.trim.cuts.filter((_, i) => i !== idx) },
    });
    flashOsd("Pause restored");
  };

  const selectZoom = (z: ZoomKeyframe) => {
    if (z.id === selectedZoomId) {
      setSelectedZoomId(null);
      setAimMode(false);
      return;
    }
    setSelectedZoomId(z.id);
    setInspectorTab("motion");
    setAimMode(false);
    seekTo(z.start_ms + Math.min(700, (z.end_ms - z.start_ms) / 2));
  };

  const updateSelectedZoom = (patch: Partial<ZoomKeyframe>) => {
    if (!selectedZoom) return;
    updateProject({
      zooms: project.zooms.map((z) => (z.id === selectedZoom.id ? { ...z, ...patch } : z)),
    });
  };

  const handleExport = async () => {
    if (project.demo_mode || !project.video_path) {
      showNote("Sample projects can’t be exported. Record a clip first.");
      return;
    }
    setExporting(true);
    try {
      const rev = onFlushSave ? await onFlushSave(project.id) : project.revision;
      const res = await exportVideoRemote(
        project.id,
        { preset: exportPreset, fps: project.fps },
        rev,
      );
      const mb = (res.size_bytes / (1024 * 1024)).toFixed(1);
      showNote(`Exported ${res.output_path.split("/").pop()} · ${mb} MB`);
    } catch (err) {
      showNote(err instanceof Error ? err.message : "Export failed", true);
    } finally {
      setExporting(false);
    }
  };

  const ruler = useMemo(() => {
    const { minor, major } = tickStep(totalDur, trackWidth);
    const pxPerMs = trackWidth / totalDur;
    let minorD = "";
    let majorD = "";
    const labels: number[] = [];
    for (let t = 0; t <= totalDur + 1; t += minor) {
      const x = Math.round(t * pxPerMs) + 0.5;
      if (t % major === 0) {
        majorD += `M${x} 13V24`;
        if (t < totalDur - 400) labels.push(t);
      } else {
        minorD += `M${x} 18V24`;
      }
    }
    return { minorD, majorD, labels };
  }, [totalDur, trackWidth]);

  const trimStartPx = (project.trim.start_ms / totalDur) * trackWidth;
  const trimWidthPx = Math.max(
    1,
    ((project.trim.end_ms - project.trim.start_ms) / totalDur) * trackWidth,
  );

  const wave = useMemo(() => {
    if (!peaks || peaks.length === 0) return null;
    const n = Math.max(8, Math.floor(trimWidthPx / 3));
    const a0 = project.trim.start_ms / totalDur;
    const span = (project.trim.end_ms - project.trim.start_ms) / totalDur;
    let d = "";
    for (let i = 0; i < n; i++) {
      const m = peakIn(peaks, a0 + (i / n) * span, a0 + ((i + 1) / n) * span);
      const h = Math.max(1.5, m * WAVE_H);
      d += `M${i * 3 + 0.6} ${(WAVE_H - h).toFixed(2)}h1.8v${h.toFixed(2)}h-1.8z`;
    }
    return { d, w: n * 3 };
  }, [peaks, trimWidthPx, project.trim.start_ms, project.trim.end_ms, totalDur]);

  const tileW = Math.max(
    24,
    Math.round(
      FILM_TRACK_H * Math.max(0.25, Math.min(4, project.width / Math.max(1, project.height))),
    ),
  );
  const tiles = useMemo(() => {
    const n = Math.max(1, Math.ceil(trackWidth / tileW));
    return Array.from({ length: n }, (_, i) => {
      const frac = Math.min(0.9999, ((i + 0.5) * tileW) / Math.max(1, trackWidth));
      return frames.length ? (frames[Math.floor(frac * frames.length)] ?? null) : null;
    });
  }, [trackWidth, tileW, frames]);

  const cutsMs = project.trim.cuts.reduce((acc, [a, b]) => acc + Math.max(0, b - a), 0);
  const silenceSummary =
    project.trim.cuts.length > 0
      ? `${project.demo_mode ? "Sample: " : ""}${project.trim.cuts.length} pause${project.trim.cuts.length === 1 ? "" : "s"} marked · ${(cutsMs / 1000).toFixed(1)}s saved`
      : null;

  const aimViewport = (() => {
    if (!aimMode || !selectedZoom) return null;
    const s = Math.max(1, selectedZoom.scale);
    const vw = geo.frameW / s;
    const vh = geo.frameH / s;
    const cx = Math.max(vw / 2, Math.min(geo.frameW - vw / 2, selectedZoom.target_x * geo.frameW));
    const cy = Math.max(vh / 2, Math.min(geo.frameH - vh / 2, selectedZoom.target_y * geo.frameH));
    return {
      left: `${((geo.pad + cx - vw / 2) / geo.outW) * 100}%`,
      top: `${((geo.pad + cy - vh / 2) / geo.outH) * 100}%`,
      width: `${(vw / geo.outW) * 100}%`,
      height: `${(vh / geo.outH) * 100}%`,
    };
  })();

  const pct = (ms: number) => `${(ms / totalDur) * 100}%`;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const fitPct = Math.round((geo.frameW / geo.outW) * 100);
  const trimmedMs = Math.max(0, project.trim.end_ms - project.trim.start_ms - cutsMs);
  const clipName = project.demo_mode ? "Sample take" : fileName(project.video_path) || "Recording";
  const audioLabel = project.audio_tracks?.length
    ? project.audio_tracks.join(" + ")
    : "Voice · System audio";
  const musicName = fileName(audioMix.music_path);
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(project.trim.speed) + 1) % SPEEDS.length] ?? 1;

  const frameControls = (
    <>
      <SliderField
        label="Padding"
        min={0}
        max={180}
        step={2}
        value={project.frame.padding}
        onChange={(v) => updateProject({ frame: { ...project.frame, padding: v } })}
        format={(v) => `${v}px`}
      />
      <SliderField
        label="Corners"
        min={0}
        max={48}
        value={project.frame.radius}
        onChange={(v) => updateProject({ frame: { ...project.frame, radius: v } })}
        format={(v) => `${v}px`}
      />
      <SliderField
        label="Shadow"
        min={0}
        max={1}
        step={0.01}
        value={project.frame.shadow}
        onChange={(v) => updateProject({ frame: { ...project.frame, shadow: v } })}
        format={(v) => `${Math.round(v * 100)}%`}
      />
    </>
  );

  const halftoneRow = (
    <SwitchRow
      label="Halftone texture"
      checked={Boolean(project.backdrop.halftone)}
      onChange={(v) => updateProject({ backdrop: { ...project.backdrop, halftone: v } })}
    />
  );

  const audioToggles = (
    <>
      <SwitchRow
        label="Voice denoise"
        hint="RNNoise on the mic track"
        checked={audioMix.denoise_mic}
        onChange={(v) => updateAudioMix({ denoise_mic: v })}
      />
      <SwitchRow
        label="80 Hz rumble filter"
        hint="Removes desk thumps and hum"
        checked={audioMix.highpass_mic}
        onChange={(v) => updateAudioMix({ highpass_mic: v })}
      />
      <SwitchRow
        label="Normalize loudness"
        hint="−16 LUFS, the podcast standard"
        checked={audioMix.normalize_lufs}
        onChange={(v) => updateAudioMix({ normalize_lufs: v })}
      />
    </>
  );

  const audioLevels = (
    <>
      <SliderField
        label="Mic level"
        min={0}
        max={2}
        step={0.05}
        value={audioMix.mic_gain}
        onChange={(v) => updateAudioMix({ mic_gain: v })}
        format={(v) => `${Math.round(v * 100)}%`}
      />
      <SliderField
        label="System level"
        min={0}
        max={2}
        step={0.05}
        value={audioMix.system_gain}
        onChange={(v) => updateAudioMix({ system_gain: v })}
        format={(v) => `${Math.round(v * 100)}%`}
      />
      <SwitchRow
        label="Auto-duck music"
        hint="Lowers music while you talk"
        checked={audioMix.auto_duck_music}
        onChange={(v) => updateAudioMix({ auto_duck_music: v })}
      />
    </>
  );

  const masterButton = (
    <button
      type="button"
      className="btn btn-secondary pressable w-full"
      disabled={mixingAudio}
      onClick={() => void handleRenderAudioMix()}
    >
      {mixingAudio ? <Spinner /> : <Wand2 className="jiggle-icon" strokeWidth={1.75} />}
      {mixingAudio ? "Mastering…" : "Master studio mix"}
    </button>
  );

  const cursorControls = (
    <>
      <SwitchRow
        label="Smooth movement"
        checked={project.smooth_cursor}
        onChange={(v) => updateProject({ smooth_cursor: v })}
      />
      <SwitchRow
        label="Click highlights"
        checked={project.click_ripples}
        onChange={(v) => updateProject({ click_ripples: v })}
      />
      <SwitchRow
        label="Keystrokes"
        checked={project.show_keystrokes}
        onChange={(v) => updateProject({ show_keystrokes: v })}
      />
      <SliderField
        label="Cursor size"
        min={0.8}
        max={2}
        step={0.05}
        value={project.cursor_scale}
        onChange={(v) => updateProject({ cursor_scale: v })}
        format={(v) => `${v.toFixed(2)}×`}
      />
    </>
  );

  const transitionControl = (
    <Segmented<TransitionStyle>
      label="Transition"
      full
      size="sm"
      value={transition}
      onChange={(v) => updateProject({ transition: v })}
      options={(["cut", "fade", "dissolve", "zoom-punch"] as TransitionStyle[]).map((v) => ({
        value: v,
        label: TRANSITION_LABEL[v],
      }))}
    />
  );

  const cameraBasics = (
    <>
      <SwitchRow
        label="Show camera"
        checked={webcam.enabled}
        onChange={(v) => updateWebcam({ enabled: v })}
      />
      <div className={`ve-stack ${webcam.enabled ? "" : "is-off"}`} aria-disabled={!webcam.enabled}>
        <Segmented<WebcamShape>
          label="Shape"
          full
          size="sm"
          value={webcam.shape}
          onChange={(v) => updateWebcam({ shape: v })}
          options={[
            { value: "circle", label: "Circle" },
            { value: "squircle", label: "Squircle" },
            { value: "rounded", label: "Rounded" },
          ]}
        />
        <SliderField
          label="Size"
          min={0.12}
          max={0.34}
          step={0.01}
          value={webcam.size}
          disabled={!webcam.enabled}
          onChange={(v) => updateWebcam({ size: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <SwitchRow
          label="Shrink while zoomed"
          checked={webcam.auto_shrink_on_zoom}
          onChange={(v) => updateWebcam({ auto_shrink_on_zoom: v })}
          disabled={!webcam.enabled}
        />
      </div>
    </>
  );

  const detectButton = (
    <button
      type="button"
      className="btn btn-secondary pressable flex-1"
      disabled={analyzing}
      onClick={() => void handleSilences()}
    >
      {analyzing ? <Spinner /> : <Wand2 className="jiggle-icon" strokeWidth={1.75} />}
      {analyzing ? "Listening…" : project.trim.cuts.length ? "Detect again" : "Detect pauses"}
    </button>
  );

  const backdropLabel =
    BACKDROP_PRESETS.find((b) => b.preset_id === project.backdrop.preset_id)?.label ?? "Custom";
  const trimDirty =
    project.trim.start_ms !== 0 ||
    project.trim.end_ms !== project.duration_ms ||
    project.trim.cuts.length > 0;

  const renderInspector = (): ReactNode => {
    if (inspectorTab === "motion") {
      return (
        <>
          <InspectorGroup
            title="Zooms"
            aside={
              <button
                type="button"
                className="btn btn-ghost btn-sm pressable"
                onClick={addZoomAtPlayhead}
                title="Add zoom at playhead (Z)"
              >
                <Plus strokeWidth={2} />
                Add
              </button>
            }
          >
            {project.zooms.length > 0 ? (
              <ul className="insp-list">
                {project.zooms.map((z, i) => (
                  <li key={z.id}>
                    <button
                      type="button"
                      className="insp-list-row"
                      aria-pressed={z.id === selectedZoomId}
                      onClick={() => selectZoom(z)}
                    >
                      <span className="insp-zoom-dot" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">
                        Zoom {i + 1}
                        {z.auto ? <span className="ink-3"> · auto</span> : null}
                      </span>
                      <span className="insp-num">{rulerLabel(z.start_ms)}</span>
                      <span className="insp-num ink-1">{z.scale.toFixed(1)}×</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="insp-note">
                No zooms yet. Press <kbd className="kbd">Z</kbd> at the playhead to punch in.
              </p>
            )}
          </InspectorGroup>
          {selectedZoom && (
            <InspectorGroup
              title="Selected zoom"
              aside={
                <span className="insp-num">
                  {formatTimecode(selectedZoom.start_ms)} – {formatTimecode(selectedZoom.end_ms)}
                </span>
              }
            >
              <SliderField
                label="Depth"
                min={1.2}
                max={2.5}
                step={0.05}
                value={selectedZoom.scale}
                onChange={(v) => updateSelectedZoom({ scale: v })}
                format={(v) => `${v.toFixed(2)}×`}
              />
              <div className="sfield">
                <span className="sfield-label">Ease</span>
                <Segmented<EasingStyle>
                  label="Ease"
                  full
                  value={selectedZoom.easing}
                  onChange={(v) => updateSelectedZoom({ easing: v })}
                  options={[
                    { value: "quick", label: "Quick" },
                    { value: "smooth", label: "Smooth" },
                    { value: "mellow", label: "Mellow" },
                  ]}
                />
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="btn btn-secondary pressable flex-1"
                  aria-pressed={aimMode}
                  onClick={() => setAimMode((a) => !a)}
                >
                  <Crosshair strokeWidth={1.75} />
                  {aimMode ? "Done aiming" : "Set focus point"}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-icon pressable"
                  aria-label="Delete zoom"
                  title="Delete zoom (Del)"
                  onClick={deleteSelectedZoom}
                >
                  <Trash2 strokeWidth={1.75} />
                </button>
              </div>
            </InspectorGroup>
          )}
          <InspectorGroup
            title="Cursor"
            aside={<span className="insp-num">{project.cursor_scale.toFixed(2)}×</span>}
          >
            {cursorControls}
          </InspectorGroup>
          <InspectorGroup
            title="Clip transition"
            aside={<span className="insp-num">{TRANSITION_LABEL[transition]}</span>}
          >
            {transitionControl}
          </InspectorGroup>
        </>
      );
    }
    if (inspectorTab === "audio") {
      return (
        <>
          <InspectorGroup
            title="Clean up"
            aside={
              <span className={`insp-num ${audioMix.normalize_lufs ? "ink-1" : ""}`}>
                {audioMix.normalize_lufs ? `${audioMix.target_lufs} LUFS` : "Raw"}
              </span>
            }
          >
            {audioToggles}
          </InspectorGroup>
          <InspectorGroup title="Levels">{audioLevels}</InspectorGroup>
          <InspectorGroup title="Studio mix">
            <p className="insp-note">
              Render a mastered preview with the chain above. Export uses the same mix.
            </p>
            {masterButton}
          </InspectorGroup>
          <InspectorGroup
            title="Preview"
            aside={
              <span className="insp-num">{muted ? "Muted" : `${Math.round(volume * 100)}%`}</span>
            }
          >
            <SliderField
              label="Volume"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(v) => setVolumeBoth(v)}
              format={(v) => `${Math.round(v * 100)}%`}
            />
            <SwitchRow
              label="Mute preview"
              hint="M"
              checked={muted}
              onChange={() => toggleMute()}
            />
          </InspectorGroup>
        </>
      );
    }
    if (inspectorTab === "camera") {
      return (
        <>
          <InspectorGroup
            title="Bubble"
            aside={
              <span className="insp-num">
                {webcam.enabled ? `${Math.round(webcam.size * 100)}%` : "Off"}
              </span>
            }
          >
            {cameraBasics}
          </InspectorGroup>
          <InspectorGroup title="Framing" disabled={!webcam.enabled}>
            <RulerCropper
              label="Framing"
              shape={webcam.shape}
              disabled={!webcam.enabled}
              value={{ zoom: webcam.crop_zoom ?? 1, x: webcam.crop_x ?? 0, y: webcam.crop_y ?? 0 }}
              onChange={(c) => updateWebcam({ crop_zoom: c.zoom, crop_x: c.x, crop_y: c.y })}
            />
            <SwitchRow
              label="Mirror"
              checked={webcam.mirror}
              onChange={(v) => updateWebcam({ mirror: v })}
              disabled={!webcam.enabled}
            />
            <SwitchRow
              label="Outline"
              checked={webcam.border}
              onChange={(v) => updateWebcam({ border: v })}
              disabled={!webcam.enabled}
            />
          </InspectorGroup>
          <InspectorGroup
            title="Device"
            disabled={!webcam.enabled}
            aside={liveCamActive ? <ValueBadge tone="accent">Live</ValueBadge> : undefined}
          >
            <label className="sr-only" htmlFor="cam-source">
              Camera source
            </label>
            <select
              id="cam-source"
              className="select w-full"
              disabled={!webcam.enabled}
              value={selectedCamId}
              onChange={(e) => {
                setSelectedCamId(e.target.value);
                if (liveCamActive) void toggleLiveCam(e.target.value);
              }}
            >
              <option value="">Default camera</option>
              {browserCams.map((c, i) => (
                <option
                  key={c.deviceId || `cam-${c.label || "default"}-${c.groupId}`}
                  value={c.deviceId}
                >
                  {c.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary pressable w-full"
              disabled={!webcam.enabled}
              onClick={() => void toggleLiveCam()}
            >
              {liveCamActive ? "Disconnect" : "Connect live camera"}
            </button>
            <p className="insp-note">
              iPhone: <code className="mono ink-2">reaper iphone-cam --url …</code>
              {cameraInv?.has_usbmuxd ? " (USB ready)" : ""}
            </p>
          </InspectorGroup>
        </>
      );
    }
    return (
      <>
        <InspectorGroup
          title="Clip"
          aside={<span className="insp-num">{formatDuration(trimmedMs)} out</span>}
        >
          <div className="insp-clip">
            <span className="insp-clip-thumb">
              {frames[0] ? (
                <img
                  src={frames[Math.floor(frames.length / 3)] ?? frames[0]}
                  alt=""
                  draggable={false}
                />
              ) : null}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[12.5px] ink-1" title={clipName}>
                {clipName}
              </span>
              <span className="insp-num">
                {project.width}×{project.height} · {project.fps} fps ·{" "}
                {formatDuration(project.duration_ms)}
              </span>
            </span>
          </div>
        </InspectorGroup>
        <InspectorGroup title="Backdrop" aside={<span className="insp-meta">{backdropLabel}</span>}>
          <div className="insp-swatches" role="radiogroup" aria-label="Backdrop">
            {BACKDROP_PRESETS.map((b) => (
              <button
                key={b.preset_id}
                type="button"
                role="radio"
                aria-checked={project.backdrop.preset_id === b.preset_id}
                aria-label={b.label}
                title={b.label}
                className="swatch"
                style={{ background: backdropCss(b) }}
                onClick={() =>
                  updateProject({ backdrop: backdropOf(b, project.backdrop.halftone) })
                }
              />
            ))}
          </div>
          {halftoneRow}
        </InspectorGroup>
        <InspectorGroup title="Frame" aside={<span className="insp-num">{fitPct}% fit</span>}>
          {frameControls}
        </InspectorGroup>
        <InspectorGroup
          title="Trim & speed"
          aside={<span className="insp-num">{project.trim.speed}×</span>}
        >
          <Segmented
            label="Playback speed"
            full
            value={project.trim.speed}
            onChange={(sp) => updateProject({ trim: { ...project.trim, speed: sp } })}
            options={SPEEDS.map((v) => ({ value: v, label: <span className="tnum">{v}×</span> }))}
          />
          <div className="insp-inout">
            <button
              type="button"
              className="insp-inout-cell pressable"
              onClick={() => setTrimPoint("in")}
              title="Set in at playhead (I)"
            >
              <span className="insp-inout-k">In</span>
              <span className="mono tnum">{formatTimecode(project.trim.start_ms)}</span>
            </button>
            <button
              type="button"
              className="insp-inout-cell pressable"
              onClick={() => setTrimPoint("out")}
              title="Set out at playhead (O)"
            >
              <span className="insp-inout-k">Out</span>
              <span className="mono tnum">{formatTimecode(project.trim.end_ms)}</span>
            </button>
          </div>
          <p className="insp-note">
            {silenceSummary ?? "Find long pauses in your voice and mark them for removal."}
          </p>
          <div className="flex gap-1.5">
            {detectButton}
            <button
              type="button"
              className="btn btn-ghost btn-icon pressable"
              aria-label="Reset trim and pauses"
              title="Reset trim and pauses"
              disabled={!trimDirty}
              onClick={() =>
                updateProject({
                  trim: { ...project.trim, start_ms: 0, end_ms: project.duration_ms, cuts: [] },
                })
              }
            >
              <RotateCcw strokeWidth={1.75} />
            </button>
          </div>
        </InspectorGroup>
        {project.chapters && project.chapters.length > 0 && (
          <InspectorGroup
            title="Chapters"
            aside={<span className="insp-num">{project.chapters.length}</span>}
          >
            <ul className="insp-list">
              {project.chapters.map((ch) => (
                <li key={ch.t_ms}>
                  <button type="button" className="insp-list-row" onClick={() => seekTo(ch.t_ms)}>
                    <span className="insp-num">{rulerLabel(ch.t_ms)}</span>
                    <span className="min-w-0 flex-1 truncate">{ch.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </InspectorGroup>
        )}
        {multiMonitor && (
          <InspectorGroup
            title="Displays"
            aside={
              <span className="insp-num">
                {monitorSwitches.length} switch{monitorSwitches.length === 1 ? "" : "es"}
              </span>
            }
          >
            <ul className="insp-list">
              {monitorTracks.map((t) => (
                <li key={t.name} className="insp-list-row is-static">
                  <Monitor strokeWidth={1.75} className="insp-list-icon" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  <span className="insp-num">
                    {t.width}×{t.height}
                  </span>
                </li>
              ))}
            </ul>
            <SliderField
              label="Switch transition"
              min={0}
              max={800}
              step={20}
              value={monitorTransitionMs}
              onChange={(v) => updateProject({ monitor_transition_ms: v })}
              format={(v) => (v === 0 ? "Cut" : `${v} ms`)}
            />
          </InspectorGroup>
        )}
      </>
    );
  };

  return (
    <div className="ve" data-inspector={inspectorVisible ? "open" : "closed"}>
      {videoSrc && (
        <>
          <video
            ref={videoRef}
            src={videoSrc}
            crossOrigin="anonymous"
            className="hidden"
            playsInline
            preload="auto"
            onWaiting={() => {
              if (spinnerTimerRef.current) window.clearTimeout(spinnerTimerRef.current);
              spinnerTimerRef.current = window.setTimeout(() => setShowSpinner(true), 300);
            }}
            onPlaying={() => clearSpinner()}
            onPause={() => clearSpinner()}
            onCanPlay={() => clearSpinner()}
            onSeeked={() => {
              clearSpinner();
              if (!playingRef.current) renderAt(playheadRef.current);
            }}
            onLoadedData={() => {
              clearSpinner();
              applyMediaRate();
              const v = videoRef.current;
              if (v) v.currentTime = playheadRef.current / 1000;
              renderAt(playheadRef.current);
            }}
            onEnded={() => setPlayingBoth(false)}
          />
          <video
            ref={hoverVideoRef}
            src={videoSrc}
            crossOrigin="anonymous"
            className="hidden"
            muted
            playsInline
            preload="auto"
            onSeeked={() => {
              if (hoverCardRef.current?.classList.contains("is-visible") && !hoverRafRef.current) {
                hoverRafRef.current = requestAnimationFrame(drawHover);
              }
            }}
          />
        </>
      )}
      {mixAudioSrc && (
        <audio
          ref={mixAudioRef}
          src={mixAudioSrc}
          crossOrigin="anonymous"
          className="hidden"
          preload="auto"
          onLoadedData={() => {
            applyMediaRate();
            syncMixAudio(playheadRef.current, true);
            if (playingRef.current) void mixAudioRef.current?.play().catch(() => undefined);
          }}
        />
      )}
      <video
        ref={webcamVideoRef}
        src={!liveCamActive && webcamFileSrc ? webcamFileSrc : undefined}
        crossOrigin="anonymous"
        className="hidden"
        muted
        playsInline
        loop
      />
      <video ref={pipVideoRef} className="hidden" muted playsInline />
      {!project.demo_mode &&
        monitorTracks.map((t) => (
          <video
            key={t.name}
            ref={(el) => {
              monitorVideosRef.current[t.name] = el;
            }}
            src={mediaUrl(t.proxy_path || t.video_path) ?? undefined}
            crossOrigin="anonymous"
            className="hidden"
            muted
            playsInline
            preload="auto"
            onLoadedData={(e) => {
              e.currentTarget.currentTime = playheadRef.current / 1000;
              if (!playingRef.current) renderAt(playheadRef.current);
            }}
            onSeeked={() => {
              if (!playingRef.current) renderAt(playheadRef.current);
            }}
          />
        ))}

      <header className="ve-header">
        <div className="ve-header-l">
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Back to library"
            title="Library"
            onClick={onBack}
          >
            <ArrowLeft strokeWidth={1.75} />
          </button>
          <Mark size={22} />
          <span className="ve-crumb ve-hide-sm">Recordings</span>
          <span className="ve-crumb-sep ve-hide-sm" aria-hidden="true">
            /
          </span>
          <input
            aria-label="Project title"
            value={project.title}
            onChange={(e) => updateProject({ title: e.target.value })}
            className="ve-title"
            spellCheck={false}
          />
        </div>
        <div className="ve-header-r">
          <div
            role="status"
            aria-live="polite"
            className={`ve-note ${note ? "is-visible" : ""} ${note?.error ? "is-error" : ""}`}
          >
            {note && (
              <span
                className={`status-dot ${note.error ? "bg-[var(--danger)]" : "bg-[var(--ok)]"}`}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{note?.text}</span>
          </div>
          <div className="ve-hide-sm flex items-center">
            <button
              type="button"
              className="btn btn-ghost btn-icon pressable"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={undoCount === 0}
              onClick={undoEdit}
            >
              <Undo2 strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon pressable"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={redoCount === 0}
              onClick={redoEdit}
            >
              <Redo2 strokeWidth={1.75} />
            </button>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable ve-hide-compact"
            aria-label={inspectorOpen ? "Hide inspector" : "Show inspector"}
            aria-expanded={inspectorOpen}
            aria-controls="ve-inspector"
            title={inspectorOpen ? "Hide inspector" : "Show inspector"}
            onClick={() => setInspectorOpen((o) => !o)}
          >
            {inspectorOpen ? (
              <PanelRightClose strokeWidth={1.75} />
            ) : (
              <PanelRightOpen strokeWidth={1.75} />
            )}
          </button>
          <span className="ve-sep ve-hide-sm" aria-hidden="true" />
          <label className="sr-only" htmlFor="export-preset">
            Export preset
          </label>
          <select
            id="export-preset"
            className="select ve-preset"
            value={exportPreset}
            onChange={(e) => setExportPreset(e.target.value as ExportPreset)}
          >
            {EXPORT_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary pressable ve-cta"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            {exporting ? <Spinner /> : <Upload strokeWidth={2} />}
            <span>{exporting ? "Exporting" : "Export"}</span>
          </button>
        </div>
      </header>

      <div className="ve-body">
        <section className="ve-player" aria-label="Player">
          <div ref={stageRef} className="stage ve-stage">
            <div className="relative" style={{ width: canvasBox.w, height: canvasBox.h }}>
              <canvas
                ref={canvasRef}
                aria-label="Preview. Space plays, hold for 2×."
                className="ve-canvas"
                style={{
                  cursor: aimMode && selectedZoom ? "crosshair" : "default",
                  touchAction: "none",
                }}
                onPointerDown={onCanvasPointerDown}
                onPointerMove={onCanvasPointerMove}
                onPointerUp={onCanvasPointerUp}
                onPointerCancel={onCanvasPointerCancel}
                onLostPointerCapture={onCanvasPointerCancel}
                onDoubleClick={toggleFullscreen}
              />
              {aimViewport && <div className="ve-aim" style={aimViewport} />}
            </div>

            {(holdFast || osd) && (
              <div className="osd" style={{ transform: "translateX(-50%)" }}>
                {holdFast ? "2×" : osd}
              </div>
            )}
            {aimMode && selectedZoom && (
              <div
                className="osd"
                style={{ top: "auto", bottom: 14, transform: "translateX(-50%)" }}
              >
                <Crosshair className="h-3.5 w-3.5" strokeWidth={2} />
                Click where the zoom should land
              </div>
            )}
            {showSpinner && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-white">
                <Spinner className="!h-6 !w-6" />
              </div>
            )}
          </div>

          <div className="ve-transport">
            <div className="ve-transport-time">
              <span className="mono tnum">
                <span ref={timecodeElRef} className="ink-1">
                  {formatTimecode(initialPlayhead)}
                </span>
                <span className="ink-3"> / {formatTimecode(project.duration_ms)}</span>
              </span>
              <span ref={chapterElRef} className="ve-transport-chapter" />
            </div>
            <div className="ve-transport-c">
              <button
                type="button"
                className="ve-play pressable"
                aria-label={playing ? "Pause" : "Play"}
                title={playing ? "Pause (Space)" : "Play (Space)"}
                onClick={togglePlay}
              >
                {playing ? (
                  <Pause strokeWidth={2} fill="currentColor" />
                ) : (
                  <Play strokeWidth={2} fill="currentColor" />
                )}
              </button>
            </div>
            <div className="ve-transport-ctrls">
              <button
                type="button"
                className={`ve-chip is-button mono tnum pressable ${holdFast ? "is-hot" : ""}`}
                title="Playback speed · hold Space for 2×"
                aria-label={`Playback speed ${project.trim.speed}×, switch to ${nextSpeed}×`}
                onClick={() => updateProject({ trim: { ...project.trim, speed: nextSpeed } })}
              >
                {holdFast ? "2×" : `${project.trim.speed}×`}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label={muted ? "Unmute" : "Mute"}
                title="Mute (M)"
                onClick={toggleMute}
              >
                <VolumeIcon strokeWidth={1.75} />
              </button>
              <input
                type="range"
                className="range ve-volume"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => setVolumeBoth(Number(e.target.value))}
                style={{ "--fill": `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
              />
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable ve-hide-sm"
                aria-label="Picture in picture"
                title="Picture in picture (Shift+I)"
                onClick={() => void togglePip()}
              >
                <PictureInPicture2 strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label="Fullscreen"
                title="Fullscreen (F)"
                onClick={toggleFullscreen}
              >
                <Maximize2 strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </section>

        <aside
          className="ve-inspector"
          id="ve-inspector"
          aria-label="Inspector"
          inert={!inspectorVisible}
        >
          <div className="ve-inspector-inner">
            <div className="ve-insp-tabs">
              <Segmented<InspectorTab>
                label="Inspector"
                full
                value={inspectorTab}
                onChange={setInspectorTab}
                options={INSPECTOR_TABS}
              />
            </div>
            <div className="ve-insp-scroll scroll-y">{renderInspector()}</div>
          </div>
        </aside>

        <section ref={tlPanelRef} className="ve-timeline" aria-label="Timeline">
          <div
            ref={hoverCardRef}
            className="tl-hover"
            style={{ width: HOVER_W }}
            aria-hidden="true"
          >
            <canvas ref={hoverCanvasRef} />
            <div className="tl-hover-meta">
              <span ref={hoverTimeRef} className="mono" />
              <span ref={hoverTitleRef} className="truncate ink-3" />
            </div>
          </div>

          <div className="ve-tl-toolbar">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label="Delete selected zoom"
                title="Delete selected zoom (Del)"
                disabled={!selectedZoom}
                onClick={deleteSelectedZoom}
              >
                <Trash2 strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label="Cut pause at playhead"
                title="Cut pause at playhead (S)"
                onClick={cutAtPlayhead}
              >
                <Scissors strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label="Add zoom at playhead"
                title="Add zoom at playhead (Z)"
                onClick={addZoomAtPlayhead}
              >
                <ZoomIn strokeWidth={1.75} />
              </button>
              <span className="ve-sep" aria-hidden="true" />
              <button
                type="button"
                className="btn btn-ghost btn-sm pressable ve-detect"
                disabled={analyzing}
                onClick={() => void handleSilences()}
                title="Find long pauses in the audio"
              >
                {analyzing ? (
                  <Spinner className="!h-3.5 !w-3.5" />
                ) : (
                  <Wand2 className="jiggle-icon" strokeWidth={1.75} />
                )}
                <span className="ve-hide-sm">Detect pauses</span>
              </button>
              <span className="ve-tl-summary ve-hide-sm">{silenceSummary ?? ""}</span>
            </div>
            <div className="ve-tl-zoom">
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label="Zoom timeline out"
                disabled={tlZoom <= TL_ZOOM_MIN}
                onClick={() => setTimelineZoom(tlZoom - 0.5)}
              >
                <ZoomOut strokeWidth={1.75} />
              </button>
              <input
                type="range"
                className="range"
                aria-label="Timeline zoom"
                min={TL_ZOOM_MIN}
                max={TL_ZOOM_MAX}
                step={0.25}
                value={tlZoom}
                onChange={(e) => setTimelineZoom(Number(e.target.value))}
                style={
                  {
                    "--fill": `${((tlZoom - TL_ZOOM_MIN) / (TL_ZOOM_MAX - TL_ZOOM_MIN)) * 100}%`,
                  } as CSSProperties
                }
              />
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm pressable"
                aria-label="Zoom timeline in"
                disabled={tlZoom >= TL_ZOOM_MAX}
                onClick={() => setTimelineZoom(tlZoom + 0.5)}
              >
                <ZoomIn strokeWidth={1.75} />
              </button>
              <span className="insp-num ve-hide-sm ve-tl-zoom-val">
                {tlZoom.toFixed(tlZoom % 1 === 0 ? 0 : 2)}×
              </span>
            </div>
          </div>

          <div className="ve-tl-body">
            <div ref={tlScrollRef} className="ve-tl-scroll">
              <div
                ref={tracksRef}
                className="ve-tl-content"
                style={{ width: `${tlZoom * 100}%` }}
                onPointerDown={onTrackPointerDown}
                onPointerMove={onTrackPointerMove}
                onPointerUp={onTrackPointerUp}
                onPointerCancel={onTrackPointerUp}
                onPointerLeave={hideHover}
              >
                <div className="ve-ruler" aria-hidden="true">
                  <svg className="ve-ruler-ticks" width={trackWidth} height={24} aria-hidden="true">
                    <path d={ruler.minorD} className="ve-tick-minor" shapeRendering="crispEdges" />
                    <path d={ruler.majorD} className="ve-tick-major" shapeRendering="crispEdges" />
                  </svg>
                  {ruler.labels.map((t) => (
                    <span
                      key={t}
                      className="ve-ruler-label mono tnum"
                      style={{ left: `calc(${pct(t)} + 4px)` }}
                    >
                      {rulerLabel(t)}
                    </span>
                  ))}
                  {(project.chapters ?? []).slice(1).map((ch) => (
                    <span
                      key={ch.t_ms}
                      className="ve-ruler-chapter"
                      style={{ left: pct(ch.t_ms) }}
                      title={ch.title}
                    />
                  ))}
                  {monitorSwitches.map((sw) => (
                    <span
                      key={`m-${sw.t_ms}`}
                      className="ve-ruler-monitor"
                      style={{ left: pct(sw.t_ms), width: `max(4px, ${pct(monitorTransitionMs)})` }}
                      title={`${sw.from_monitor} → ${sw.to_monitor} at ${formatTimecode(sw.t_ms)}`}
                    />
                  ))}
                </div>

                <div className="ve-track ve-track-video" role="group" aria-label="Video track">
                  <div className="ve-film is-ghost" aria-hidden="true">
                    {tiles.map((src, i) => (
                      <span
                        key={`ghost-${Math.round((i / Math.max(1, tiles.length)) * 10000)}`}
                        className="ve-film-tile"
                        style={{ width: tileW, backgroundImage: src ? `url(${src})` : undefined }}
                      />
                    ))}
                  </div>
                  <div className="ve-clip" style={{ left: trimStartPx, width: trimWidthPx }}>
                    <div
                      className="ve-film"
                      style={{ width: trackWidth, transform: `translate3d(${-trimStartPx}px,0,0)` }}
                      aria-hidden="true"
                    >
                      {tiles.map((src, i) => (
                        <span
                          key={`clip-${Math.round((i / Math.max(1, tiles.length)) * 10000)}`}
                          className="ve-film-tile"
                          style={{ width: tileW, backgroundImage: src ? `url(${src})` : undefined }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      className="ve-trim is-start"
                      aria-label={`Trim start ${formatTimecode(project.trim.start_ms)}. Arrow keys nudge.`}
                      title="Drag to trim the start (I sets it at the playhead)"
                      onPointerDown={onTrimPointerDown("start")}
                      onPointerMove={onTrimPointerMove}
                      onPointerUp={onTrimPointerUp}
                      onPointerCancel={onTrimPointerUp}
                      onKeyDown={onTrimKeyDown("start")}
                    />
                    <button
                      type="button"
                      className="ve-trim is-end"
                      aria-label={`Trim end ${formatTimecode(project.trim.end_ms)}. Arrow keys nudge.`}
                      title="Drag to trim the end (O sets it at the playhead)"
                      onPointerDown={onTrimPointerDown("end")}
                      onPointerMove={onTrimPointerMove}
                      onPointerUp={onTrimPointerUp}
                      onPointerCancel={onTrimPointerUp}
                      onKeyDown={onTrimKeyDown("end")}
                    />
                  </div>
                  {monitorSwitches.map((sw) => (
                    <span
                      key={`mv-${sw.t_ms}`}
                      className="ve-monitor-mark"
                      style={{ left: pct(sw.t_ms) }}
                      aria-hidden="true"
                    >
                      <span className="ve-monitor-label">{sw.to_monitor}</span>
                    </span>
                  ))}
                  {project.trim.cuts.map(([c0, c1], idx) => (
                    <button
                      key={`${c0}-${c1}`}
                      type="button"
                      className="ve-cut"
                      style={{ left: pct(c0), width: `max(8px, ${pct(c1 - c0)})` }}
                      aria-label={`Restore pause ${formatTimecode(c0)} to ${formatTimecode(c1)}`}
                      title="Cut pause · click to restore"
                      onClick={() => restoreCut(idx)}
                    >
                      <RotateCcw strokeWidth={2} />
                    </button>
                  ))}
                </div>

                <div
                  className="ve-track ve-track-audio"
                  role="group"
                  aria-label="Voice and system audio track"
                >
                  <div
                    className="ve-audio-pill"
                    data-muted={muted ? "true" : "false"}
                    style={{ left: trimStartPx, width: trimWidthPx }}
                  >
                    <span className="ve-pill-head">
                      <span className="ve-pill-icon">
                        <Mic strokeWidth={2.25} aria-hidden="true" />
                      </span>
                      <span className="truncate">{audioLabel}</span>
                    </span>
                    {wave && (
                      <svg
                        className="ve-wave"
                        viewBox={`0 0 ${wave.w} ${WAVE_H}`}
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <path d={wave.d} />
                      </svg>
                    )}
                  </div>
                  {project.trim.cuts.map(([c0, c1]) => (
                    <span
                      key={`a-${c0}-${c1}`}
                      className="ve-cut-shade"
                      style={{ left: pct(c0), width: pct(c1 - c0) }}
                    />
                  ))}
                </div>

                <div
                  className="ve-track ve-track-zoom"
                  data-music={musicName ? "true" : "false"}
                  role="group"
                  aria-label="Zoom and music track"
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) {
                      setSelectedZoomId(null);
                      setAimMode(false);
                    }
                  }}
                >
                  {project.zooms.length === 0 && !musicName && (
                    <span className="ve-track-hint">Press Z to add a zoom at the playhead</span>
                  )}
                  {musicName && (
                    <span
                      className="ve-music"
                      data-ducked={audioMix.auto_duck_music ? "true" : "false"}
                      style={{ left: trimStartPx, width: trimWidthPx }}
                      title={`${musicName}${audioMix.auto_duck_music ? " · auto-ducked under voice" : ""}`}
                    >
                      <Music strokeWidth={2.5} aria-hidden="true" />
                    </span>
                  )}
                  {project.zooms.map((z) => {
                    const active = z.id === selectedZoomId;
                    return (
                      <button
                        key={z.id}
                        type="button"
                        className="ve-zoom-pill"
                        aria-pressed={active}
                        aria-label={`${z.auto ? "Auto zoom" : "Zoom"} ${z.scale.toFixed(1)}× at ${formatTimecode(z.start_ms)}`}
                        style={{
                          left: pct(z.start_ms),
                          width: pct(Math.max(1, z.end_ms - z.start_ms)),
                        }}
                        onClick={() => selectZoom(z)}
                      >
                        {z.auto ? (
                          <Sparkles strokeWidth={2.25} aria-hidden="true" />
                        ) : (
                          <ZoomIn strokeWidth={2.25} aria-hidden="true" />
                        )}
                        <span className="tnum">{z.scale.toFixed(1)}×</span>
                      </button>
                    );
                  })}
                </div>

                <div ref={playheadElRef} className="ve-playhead" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );

  function clearSpinner() {
    if (spinnerTimerRef.current) window.clearTimeout(spinnerTimerRef.current);
    spinnerTimerRef.current = null;
    setShowSpinner(false);
  }
}
