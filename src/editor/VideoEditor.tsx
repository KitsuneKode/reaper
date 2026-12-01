import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Play,
  Pause,
  Sparkles,
  Plus,
  Trash2,
  Download,
  MousePointerClick,
  Keyboard,
  Crosshair,
  Check,
  AlertCircle,
  UserRound,
  Camera,
  FlipHorizontal2,
  Scissors,
  Volume2,
  VolumeX,
  Maximize2,
  PictureInPicture2,
  Loader2,
  Smartphone,
  Wand2,
} from "lucide-react";
import {
  DEFAULT_WEBCAM,
  type CameraInventory,
  type EasingStyle,
  type ExportPreset,
  type TransitionStyle,
  type VideoProject,
  type WebcamConfig,
  type WebcamShape,
  type ZoomKeyframe,
} from "../lib/types";
import { BACKDROP_PRESETS, backdropCss } from "../lib/presets";
import {
  chapterTitleAt,
  computeWebcamBubbleScale,
  evaluateCamera,
  formatTimecode,
  gradientVector,
  skipCutAt,
  transitionOpacityAt,
} from "../lib/spring";
import {
  analyzeVideoRemote,
  exportVideoRemote,
  fetchCameras,
  mediaUrl,
} from "../lib/bridge";

interface VideoEditorProps {
  project: VideoProject;
  onChange: (next: VideoProject) => void;
  onBack: () => void;
}

function drawSyntheticAppFrame(ctx: CanvasRenderingContext2D, w: number, h: number, tMs: number) {
  ctx.fillStyle = "#0e1017";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#141722";
  ctx.fillRect(0, 0, w * 0.2, h);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(w * 0.2, 0, 1, h);

  ctx.fillStyle = "#f8fafc";
  ctx.font = `600 ${Math.max(6, Math.round(h * 0.044))}px Inter, sans-serif`;
  ctx.fillText("Reaper Launch Studio", w * 0.24, h * 0.115);

  const pulse = 0.5 + 0.5 * Math.sin(tMs / 450);
  for (let i = 0; i < 3; i++) {
    const x = w * (0.24 + i * 0.245);
    ctx.fillStyle = "#171b27";
    ctx.beginPath();
    ctx.roundRect(x, h * 0.18, w * 0.225, h * 0.24, Math.max(4, h * 0.032));
    ctx.fill();
    ctx.strokeStyle = i === 1 ? `rgba(59,130,246,${0.35 + pulse * 0.45})` : "rgba(255,255,255,0.08)";
    ctx.lineWidth = Math.max(0.8, h * 0.003);
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = `500 ${Math.max(4, Math.round(h * 0.025))}px Inter, sans-serif`;
    ctx.fillText(["FPS Locked", "NVENC 10-bit", "Auto-Zoom"][i], x + w * 0.02, h * 0.25);

    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.max(6, Math.round(h * 0.052))}px Inter, sans-serif`;
    ctx.fillText(["120 fps", "AV1 HQ", "Spring"][i], x + w * 0.02, h * 0.34);
  }

  ctx.fillStyle = "#151924";
  ctx.beginPath();
  ctx.roundRect(w * 0.24, h * 0.47, w * 0.715, h * 0.45, Math.max(6, h * 0.035));
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.stroke();

  const bars = 14;
  for (let i = 0; i < bars; i++) {
    const bx = w * 0.275 + i * ((w * 0.64) / bars);
    const bh = h * (0.10 + Math.sin(tMs / 500 + i * 0.6) * 0.065 + (i % 3) * 0.055);
    ctx.fillStyle = i === 9 ? "#10b981" : "#3b82f6";
    ctx.beginPath();
    ctx.roundRect(bx, h * 0.85 - bh, Math.max(4, w * 0.023), bh, Math.max(2, h * 0.012));
    ctx.fill();
  }
}

function drawWebcamBubble(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  wc: WebcamConfig,
  zoomScale: number,
  tMs: number,
  webcamVid: HTMLVideoElement | null
) {
  if (!wc.enabled) return;
  const shrink = computeWebcamBubbleScale(zoomScale, wc.auto_shrink_on_zoom);
  const diameter = Math.round(ch * wc.size * shrink);
  const half = diameter * 0.5;
  const cx = Math.max(half + 12, Math.min(cw - half - 12, wc.x * cw));
  const cy = Math.max(half + 12, Math.min(ch - half - 12, wc.y * ch));
  const bx = cx - half;
  const by = cy - half;
  const radius =
    wc.shape === "circle" ? half : wc.shape === "squircle" ? diameter * 0.28 : diameter * 0.16;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.52)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.beginPath();
  ctx.roundRect(bx, by, diameter, diameter, radius);
  ctx.fillStyle = "#0b0e17";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(bx, by, diameter, diameter, radius);
  ctx.clip();

  if (webcamVid && webcamVid.readyState >= 2 && webcamVid.videoWidth > 0) {
    const vw = webcamVid.videoWidth;
    const vh = webcamVid.videoHeight;
    const side = Math.min(vw, vh);
    const sx = (vw - side) * 0.5;
    const sy = (vh - side) * 0.5;
    if (wc.mirror) {
      ctx.translate(cx, cy);
      ctx.scale(-1, 1);
      ctx.drawImage(webcamVid, sx, sy, side, side, -half, -half, diameter, diameter);
    } else {
      ctx.drawImage(webcamVid, sx, sy, side, side, bx, by, diameter, diameter);
    }
  } else {
    const g = ctx.createLinearGradient(bx, by, bx + diameter, by + diameter);
    g.addColorStop(0, "#1e293b");
    g.addColorStop(0.55, "#1d4ed8");
    g.addColorStop(1, "#0f172a");
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, diameter, diameter);

    const breathe = Math.sin(tMs / 700) * 1.5;
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.beginPath();
    ctx.arc(cx, cy - diameter * 0.11 + breathe, diameter * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy + diameter * 0.28 + breathe, diameter * 0.30, diameter * 0.22, 0, Math.PI, 0);
    ctx.fill();

    ctx.fillStyle = "rgba(16,185,129,0.92)";
    ctx.beginPath();
    ctx.arc(bx + diameter * 0.78, by + diameter * 0.22, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (wc.border) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(bx + 1, by + 1, diameter - 2, diameter - 2, radius);
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }
}

export function VideoEditor({ project, onChange, onBack }: VideoEditorProps) {
  const storageKey = `reaper:playhead:${project.id}`;
  const initialPlayhead = (() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= project.trim.start_ms && parsed < project.trim.end_ms) {
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
    return project.trim.start_ms;
  })();

  const [playing, setPlaying] = useState(true);
  const [uiPlayheadMs, setUiPlayheadMs] = useState(initialPlayhead);
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(project.zooms[0]?.id ?? null);
  const [exportPreset, setExportPreset] = useState<ExportPreset>("sharp");
  const [exporting, setExporting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [exportNote, setExportNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [liveCamActive, setLiveCamActive] = useState(false);
  const [draggingWebcam, setDraggingWebcam] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [holdFast2x, setHoldFast2x] = useState(false);
  const [osdHud, setOsdHud] = useState<string | null>(null);
  const [showSpinner, setShowSpinner] = useState(false);
  const [hoverScrub, setHoverScrub] = useState<{ pct: number; ms: number; title: string | null } | null>(null);
  const [cameraInv, setCameraInv] = useState<CameraInventory | null>(null);
  const [browserCams, setBrowserCams] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamId, setSelectedCamId] = useState<string>("");

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hoverThumbCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const playheadRef = useRef<number>(initialPlayhead);
  const projectRef = useRef<VideoProject>(project);
  const holdFastRef = useRef<boolean>(false);
  const spaceHoldTimerRef = useRef<number | null>(null);
  const pointerHoldTimerRef = useRef<number | null>(null);
  const spaceWasHoldRef = useRef<boolean>(false);
  const osdTimerRef = useRef<number | null>(null);
  const spinnerTimerRef = useRef<number | null>(null);
  const seekAccumRef = useRef<{ dir: number; totalSec: number; at: number }>({ dir: 0, totalSec: 0, at: 0 });

  projectRef.current = project;
  holdFastRef.current = holdFast2x;

  const webcam: WebcamConfig = project.webcam ?? DEFAULT_WEBCAM;
  const transition: TransitionStyle = project.transition ?? "cut";
  const selectedZoom = project.zooms.find((z) => z.id === selectedZoomId) ?? null;
  const videoSrc = mediaUrl(project.proxy_path || project.video_path);
  const webcamFileSrc = mediaUrl(project.webcam_path);

  const flashOsd = useCallback((msg: string) => {
    setOsdHud(msg);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => setOsdHud(null), 950);
  }, []);

  const updateWebcam = (patch: Partial<WebcamConfig>) => {
    onChange({ ...project, webcam: { ...webcam, ...patch } });
  };

  useEffect(() => {
    void fetchCameras().then(setCameraInv);
    if (navigator.mediaDevices?.enumerateDevices) {
      void navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setBrowserCams(list.filter((d) => d.kind === "videoinput")))
        .catch(() => {});
    }
  }, []);

  const toggleLiveCam = async (deviceIdOverride?: string) => {
    const targetId = deviceIdOverride ?? selectedCamId;
    if (liveCamActive && !deviceIdOverride) {
      liveStreamRef.current?.getTracks().forEach((t) => t.stop());
      liveStreamRef.current = null;
      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = null;
      }
      setLiveCamActive(false);
      return;
    }
    try {
      liveStreamRef.current?.getTracks().forEach((t) => t.stop());
      const videoConstraints: MediaTrackConstraints = targetId
        ? { deviceId: { exact: targetId }, width: { ideal: 640 }, height: { ideal: 640 } }
        : { width: { ideal: 640 }, height: { ideal: 640 }, facingMode: "user" };
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });
      liveStreamRef.current = stream;
      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = stream;
        await webcamVideoRef.current.play().catch(() => {});
      }
      setLiveCamActive(true);
      if (!webcam.enabled) updateWebcam({ enabled: true });
      if (navigator.mediaDevices?.enumerateDevices) {
        void navigator.mediaDevices
          .enumerateDevices()
          .then((list) => setBrowserCams(list.filter((d) => d.kind === "videoinput")))
          .catch(() => {});
      }
    } catch (err) {
      setExportNote({
        text: err instanceof Error ? `Camera unavailable: ${err.message}` : "Camera unavailable",
        error: true,
      });
    }
  };

  useEffect(() => {
    return () => {
      liveStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      if (spinnerTimerRef.current) window.clearTimeout(spinnerTimerRef.current);
      try {
        window.localStorage.setItem(storageKey, String(Math.round(playheadRef.current)));
      } catch {
        // ignore
      }
    };
  }, [storageKey]);

  const drawFrameOn = useCallback((canvas: HTMLCanvasElement, tMs: number, targetW = 960) => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const proj = projectRef.current;
    const srcAspect = Math.max(0.5, Math.min(2.6, (proj.width || 16) / Math.max(1, proj.height || 9)));
    const cw = targetW;
    const ch = Math.round(cw / srcAspect);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const scaleRatio = cw / 960;
    const pad = proj.frame.padding * 0.72 * scaleRatio;
    const fw = cw - pad * 2;
    const fh = ch - pad * 2;
    const samples = proj.telemetry?.samples ?? [];
    const keys = proj.telemetry?.keystrokes ?? [];
    const cam = evaluateCamera(tMs, proj.zooms, samples, keys, proj.smooth_cursor);

    if (proj.backdrop.kind === "solid") {
      ctx.fillStyle = proj.backdrop.color_a;
      ctx.fillRect(0, 0, cw, ch);
    } else {
      const [gx0, gy0, gx1, gy1] = gradientVector(cw, ch, proj.backdrop.angle);
      const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      grad.addColorStop(0, proj.backdrop.color_a);
      grad.addColorStop(0.52, proj.backdrop.color_b);
      grad.addColorStop(1, proj.backdrop.color_c);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
    }

    const fadeAlpha = transitionOpacityAt(tMs, proj.trim.start_ms, proj.trim.end_ms, proj.transition);
    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    ctx.shadowColor = `rgba(0,0,0,${proj.frame.shadow * 0.75})`;
    ctx.shadowBlur = proj.frame.shadow * 56 * scaleRatio;
    ctx.shadowOffsetY = proj.frame.shadow * 20 * scaleRatio;
    ctx.beginPath();
    ctx.roundRect(pad, pad, fw, fh, proj.frame.radius * scaleRatio);
    ctx.fillStyle = "#0b0d12";
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    ctx.beginPath();
    ctx.roundRect(pad, pad, fw, fh, proj.frame.radius * scaleRatio);
    ctx.clip();

    const originX = pad + fw * cam.centerX;
    const originY = pad + fh * cam.centerY;
    ctx.translate(pad + fw * 0.5, pad + fh * 0.5);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-originX, -originY);

    ctx.translate(pad, pad);
    const vid = videoRef.current;
    if (vid && !proj.demo_mode && vid.readyState >= 2 && vid.videoWidth > 0 && targetW >= 400) {
      ctx.drawImage(vid, 0, 0, fw, fh);
    } else {
      drawSyntheticAppFrame(ctx, fw, fh, tMs);
    }

    if (targetW >= 400) {
      const cx = cam.cursorX * fw;
      const cy = cam.cursorY * fh;
      if (proj.click_ripples && cam.rippleProgress !== null) {
        const r = 10 + cam.rippleProgress * 34;
        ctx.save();
        ctx.strokeStyle = `rgba(59, 130, 246, ${(1 - cam.rippleProgress) * 0.9})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const cs = proj.cursor_scale;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(cs, cs);
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 18);
      ctx.lineTo(5, 14);
      ctx.lineTo(9, 21);
      ctx.lineTo(12, 19.5);
      ctx.lineTo(8, 12.5);
      ctx.lineTo(14, 12.5);
      ctx.closePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    if (targetW >= 400) {
      drawWebcamBubble(ctx, cw, ch, proj.webcam ?? DEFAULT_WEBCAM, cam.scale, tMs, webcamVideoRef.current);

      if (proj.show_keystrokes && cam.activeKeystroke) {
        ctx.save();
        ctx.font = "600 14px Inter, sans-serif";
        const tw = ctx.measureText(cam.activeKeystroke).width + 28;
        const kx = (cw - tw) / 2;
        const ky = ch - 52;
        ctx.fillStyle = "rgba(9, 11, 16, 0.86)";
        ctx.beginPath();
        ctx.roundRect(kx, ky, tw, 32, 999);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.18)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(cam.activeKeystroke, cw / 2, ky + 16);
        ctx.restore();
      }
    }
  }, []);

  const drawFrame = useCallback(
    (tMs: number) => {
      if (canvasRef.current) drawFrameOn(canvasRef.current, tMs, 960);
    },
    [drawFrameOn]
  );

  const seekTo = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(projectRef.current.duration_ms, ms));
      playheadRef.current = clamped;
      setUiPlayheadMs(clamped);
      const vid = videoRef.current;
      if (vid && !projectRef.current.demo_mode && vid.readyState >= 1) {
        vid.currentTime = clamped / 1000;
      }
      try {
        window.localStorage.setItem(storageKey, String(Math.round(clamped)));
      } catch {
        // ignore
      }
      drawFrame(clamped);
    },
    [drawFrame, storageKey]
  );

  const toggleFullscreen = useCallback(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const togglePip = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || !document.pictureInPictureEnabled) {
      flashOsd("PiP available on live recorded clips");
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await vid.requestPictureInPicture();
      }
    } catch {
      flashOsd("Picture-in-Picture unavailable");
    }
  }, [flashOsd]);

  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const tag = (target as HTMLElement)?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;

      if (e.code === "Space") {
        e.preventDefault();
        if (e.repeat) return;
        spaceWasHoldRef.current = false;
        spaceHoldTimerRef.current = window.setTimeout(() => {
          spaceWasHoldRef.current = true;
          setHoldFast2x(true);
          setPlaying(true);
        }, 220);
        return;
      }

      if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
        e.preventDefault();
        const dir = e.code === "ArrowRight" ? 1 : -1;
        const now = performance.now();
        const prev = seekAccumRef.current;
        const nextTotal =
          prev.dir === dir && now - prev.at < 900 ? Math.min(15, prev.totalSec + 5) : 5;
        seekAccumRef.current = { dir, totalSec: nextTotal, at: now };
        seekTo(playheadRef.current + dir * 5000);
        flashOsd(`${dir > 0 ? "+" : "-"}${nextTotal}s`);
        return;
      }

      if (e.code === "ArrowUp" || e.code === "ArrowDown") {
        e.preventDefault();
        const delta = e.code === "ArrowUp" ? 0.05 : -0.05;
        setMuted(false);
        setVolume((v) => {
          const nv = Math.max(0, Math.min(1, Math.round((v + delta) * 20) / 20));
          flashOsd(`Volume ${Math.round(nv * 100)}%`);
          return nv;
        });
        return;
      }

      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setMuted((m) => {
          flashOsd(!m ? "Muted" : `Volume ${Math.round(volume * 100)}%`);
          return !m;
        });
        return;
      }

      if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        void togglePip();
        return;
      }

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space" || isTyping(e.target)) return;
      if (spaceHoldTimerRef.current) {
        window.clearTimeout(spaceHoldTimerRef.current);
        spaceHoldTimerRef.current = null;
      }
      if (spaceWasHoldRef.current) {
        setHoldFast2x(false);
        spaceWasHoldRef.current = false;
      } else {
        setPlaying((p) => !p);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      if (spaceHoldTimerRef.current) window.clearTimeout(spaceHoldTimerRef.current);
    };
  }, [flashOsd, seekTo, toggleFullscreen, togglePip, volume]);

  const effectiveSpeed = holdFast2x ? 2.0 : project.trim.speed;

  useEffect(() => {
    const vid = videoRef.current;
    if (vid && videoSrc && !project.demo_mode) {
      vid.playbackRate = effectiveSpeed;
      vid.volume = volume;
      vid.muted = muted;
      if (playing) {
        if (Math.abs(vid.currentTime * 1000 - playheadRef.current) > 150) {
          vid.currentTime = playheadRef.current / 1000;
        }
        void vid.play().catch(() => {});
      } else {
        vid.pause();
      }
    }
  }, [playing, effectiveSpeed, volume, muted, videoSrc, project.demo_mode]);

  useEffect(() => {
    drawFrame(playheadRef.current);
  }, [project, drawFrame]);

  useEffect(() => {
    if (hoverScrub && hoverThumbCanvasRef.current) {
      drawFrameOn(hoverThumbCanvasRef.current, hoverScrub.ms, 176);
    }
  }, [hoverScrub, drawFrameOn]);

  useEffect(() => {
    if (!playing) {
      drawFrame(playheadRef.current);
      return;
    }
    let raf = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;

    const tick = (now: number) => {
      const proj = projectRef.current;
      const vid = videoRef.current;
      const spd = holdFastRef.current ? 2.0 : proj.trim.speed;
      let next = playheadRef.current;

      if (vid && !proj.demo_mode && !vid.paused && vid.readyState >= 2) {
        next = vid.currentTime * 1000;
        const skipped = skipCutAt(next, proj.trim.cuts);
        if (skipped !== next) {
          next = skipped;
          vid.currentTime = next / 1000;
        }
        if (next >= proj.trim.end_ms || next < proj.trim.start_ms) {
          next = proj.trim.start_ms;
          vid.currentTime = next / 1000;
        }
      } else {
        const dt = Math.min(80, now - lastTs) * spd;
        next = skipCutAt(next + dt, proj.trim.cuts);
        if (next >= proj.trim.end_ms) {
          next = proj.trim.start_ms;
        }
      }

      lastTs = now;
      playheadRef.current = next;
      drawFrame(next);

      if (now - lastUiSync > 66) {
        lastUiSync = now;
        setUiPlayheadMs(next);
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, drawFrame]);

  const hitTestWebcam = (nx: number, ny: number): boolean => {
    if (!webcam.enabled) return false;
    const halfY = webcam.size * 0.5;
    const aspect = (project.width || 16) / Math.max(1, project.height || 9);
    const halfX = halfY / aspect;
    return Math.abs(nx - webcam.x) <= halfX && Math.abs(ny - webcam.y) <= halfY;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    if (hitTestWebcam(nx, ny)) {
      setDraggingWebcam(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    pointerHoldTimerRef.current = window.setTimeout(() => {
      setHoldFast2x(true);
      setPlaying(true);
    }, 240);

    if (!selectedZoom) return;
    onChange({
      ...project,
      zooms: project.zooms.map((z) =>
        z.id === selectedZoom.id ? { ...z, target_x: nx, target_y: ny, auto: false } : z
      ),
    });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingWebcam) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.10, Math.min(0.90, (e.clientY - rect.top) / rect.height));
    updateWebcam({ x: nx, y: ny });
  };

  const handleCanvasPointerUp = () => {
    if (pointerHoldTimerRef.current) {
      window.clearTimeout(pointerHoldTimerRef.current);
      pointerHoldTimerRef.current = null;
    }
    if (holdFast2x) setHoldFast2x(false);
    if (draggingWebcam) setDraggingWebcam(false);
  };

  const handleAiRemoveSilences = async () => {
    if (project.demo_mode || !project.video_path) {
      const sampleCuts: [number, number][] = [
        [4500, 5600],
        [9100, 9500],
      ];
      onChange({ ...project, trim: { ...project.trim, cuts: sampleCuts } });
      setExportNote({ text: "AI found 2 pauses (1.5s trimmed · click any red cut to keep it)" });
      return;
    }
    setAnalyzing(true);
    setExportNote(null);
    try {
      const rep = await analyzeVideoRemote(project.id, true);
      const cuts: [number, number][] = rep.cuts.map((c) => [c.start_ms, c.end_ms]);
      onChange({
        ...project,
        trim: { ...project.trim, cuts },
        chapters: project.chapters?.length ? project.chapters : rep.chapters,
      });
      const savedS = (rep.total_saved_ms / 1000).toFixed(1);
      setExportNote({
        text:
          cuts.length > 0
            ? `AI removed ${cuts.length} silence${cuts.length === 1 ? "" : "s"} (${savedS}s saved)`
            : "Audio is already tight — no dead air found",
      });
    } catch (err) {
      setExportNote({
        text: err instanceof Error ? err.message : "AI silence analysis failed",
        error: true,
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const keepPauseCut = (idx: number) => {
    onChange({
      ...project,
      trim: {
        ...project.trim,
        cuts: project.trim.cuts.filter((_, i) => i !== idx),
      },
    });
    flashOsd("Pause kept");
  };

  const addZoomAtPlayhead = () => {
    const start = Math.max(project.trim.start_ms, Math.round(playheadRef.current));
    const end = Math.min(project.duration_ms, start + 2200);
    const z: ZoomKeyframe = {
      id: `zoom-${Date.now()}`,
      start_ms: start,
      end_ms: Math.max(start + 600, end),
      target_x: 0.5,
      target_y: 0.5,
      scale: 1.7,
      easing: "smooth",
      auto: false,
    };
    onChange({ ...project, zooms: [...project.zooms, z] });
    setSelectedZoomId(z.id);
  };

  const updateSelectedZoom = (patch: Partial<ZoomKeyframe>) => {
    if (!selectedZoom) return;
    onChange({
      ...project,
      zooms: project.zooms.map((z) => (z.id === selectedZoom.id ? { ...z, ...patch } : z)),
    });
  };

  const removeSelectedZoom = () => {
    if (!selectedZoom) return;
    onChange({ ...project, zooms: project.zooms.filter((z) => z.id !== selectedZoom.id) });
    setSelectedZoomId(null);
  };

  const handleExportVideo = async () => {
    if (project.demo_mode || !project.video_path) {
      setExportNote({
        text: "Sample project preview — record a real clip to export with NVENC",
        error: false,
      });
      return;
    }
    setExporting(true);
    setExportNote(null);
    try {
      const res = await exportVideoRemote(project.id, { preset: exportPreset, fps: project.fps });
      const mb = (res.size_bytes / (1024 * 1024)).toFixed(1);
      setExportNote({ text: `Exported ${res.output_path} (${mb} MB)` });
    } catch (err) {
      setExportNote({
        text: err instanceof Error ? err.message : "Export failed",
        error: true,
      });
    } finally {
      setExporting(false);
    }
  };

  const totalDur = Math.max(1, project.duration_ms);
  const currentChapter = chapterTitleAt(uiPlayheadMs, project.chapters, project.zooms);

  return (
    <div className="concentric-shell flex h-full w-full flex-col gap-1.5 overflow-hidden">
      {videoSrc && !project.demo_mode && (
        <video
          ref={videoRef}
          src={videoSrc}
          crossOrigin="anonymous"
          className="hidden"
          playsInline
          onWaiting={() => {
            if (spinnerTimerRef.current) window.clearTimeout(spinnerTimerRef.current);
            spinnerTimerRef.current = window.setTimeout(() => setShowSpinner(true), 300);
          }}
          onPlaying={() => {
            if (spinnerTimerRef.current) window.clearTimeout(spinnerTimerRef.current);
            setShowSpinner(false);
          }}
          onLoadedData={() => {
            if (spinnerTimerRef.current) window.clearTimeout(spinnerTimerRef.current);
            setShowSpinner(false);
            drawFrame(playheadRef.current);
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

      <header className="concentric-card flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] cursor-pointer"
            style={{ background: "var(--bg-well)", color: "var(--text-secondary)" }}
            title="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <input
              value={project.title}
              onChange={(e) => onChange({ ...project, title: e.target.value })}
              className="bg-transparent text-sm font-semibold outline-none w-64 max-w-full truncate"
            />
            <div className="text-[11px] truncate tabular-nums" style={{ color: "var(--text-muted)" }}>
              {project.width}×{project.height} · {project.fps} fps · {project.zooms.length} zooms
              {project.trim.cuts.length > 0 ? ` · ${project.trim.cuts.length} cuts` : ""}
              {currentChapter ? ` · ${currentChapter}` : ""}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {exportNote && (
            <span
              className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium max-w-xs truncate"
              style={{
                background: exportNote.error ? "rgba(244,63,94,0.16)" : "rgba(16,185,129,0.15)",
                color: exportNote.error ? "#f43f5e" : "#10b981",
              }}
            >
              {exportNote.error ? <AlertCircle className="h-3 w-3 shrink-0" /> : <Check className="h-3 w-3 shrink-0" />}
              <span className="truncate">{exportNote.text}</span>
            </span>
          )}
          <div
            className="flex items-center gap-0.5 rounded-[11px] p-0.5 text-xs"
            style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
          >
            {(["share", "sharp", "showcase", "gif"] as ExportPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setExportPreset(p)}
                className="rounded-[9px] px-2.5 py-1 capitalize font-medium cursor-pointer"
                style={{
                  background: exportPreset === p ? "var(--bg-card)" : "transparent",
                  color: exportPreset === p ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                {p}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportVideo}
            className="flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-60"
            style={{
              background: "var(--accent)",
              color: "var(--accent-fg)",
              boxShadow: "0 8px 20px -6px var(--accent-ring)",
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? "Encoding..." : "Export NVENC"}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 gap-1.5 overflow-hidden">
        <div className="flex flex-1 flex-col gap-1.5 overflow-hidden">
          <div
            ref={stageWrapRef}
            className="concentric-card relative flex flex-1 items-center justify-center overflow-hidden p-4"
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerLeave={handleCanvasPointerUp}
              onDoubleClick={toggleFullscreen}
              title="Hold Space or video for 2× · Double-click fullscreen · Arrows skip 5s/vol · I for PiP"
              className="max-h-full max-w-full rounded-[14px] shadow-2xl select-none"
              style={{ cursor: draggingWebcam ? "grabbing" : selectedZoom ? "crosshair" : "default" }}
            />

            {holdFast2x && (
              <div className="reaper-hud-pill pointer-events-none absolute top-4 left-1/2 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
                2× Fast Preview
              </div>
            )}

            {osdHud && !holdFast2x && (
              <div className="reaper-hud-pill pointer-events-none absolute top-4 left-1/2 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white tabular-nums backdrop-blur-md">
                {osdHud}
              </div>
            )}

            {showSpinner && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                <Loader2 className="h-7 w-7 animate-spin text-white" />
              </div>
            )}

            {selectedZoom && (
              <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                <Crosshair className="h-3 w-3 text-blue-400" />
                <span>
                  Aim zoom ({selectedZoom.scale.toFixed(2)}×)
                  {webcam.enabled ? " · Drag face bubble" : ""}
                </span>
              </div>
            )}
          </div>

          <section className="concentric-card flex flex-col gap-2.5 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  title="Play / Pause (Space · hold for 2×)"
                  className="flex h-8 w-8 items-center justify-center rounded-[10px] cursor-pointer"
                  style={{ background: "var(--accent)", color: "var(--accent-fg)" }}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <span className="text-xs font-semibold tabular-nums">
                  {formatTimecode(uiPlayheadMs)}{" "}
                  <span style={{ color: "var(--text-muted)" }}>/ {formatTimecode(project.duration_ms)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  title="Mute / Unmute (M · Up/Down volume)"
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] cursor-pointer"
                  style={{ background: "var(--bg-well)", color: "var(--text-secondary)" }}
                >
                  {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void togglePip()}
                  title="Picture-in-Picture (I)"
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] cursor-pointer"
                  style={{ background: "var(--bg-well)", color: "var(--text-secondary)" }}
                >
                  <PictureInPicture2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  title="Fullscreen (F or double-click)"
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] cursor-pointer"
                  style={{ background: "var(--bg-well)", color: "var(--text-secondary)" }}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAiRemoveSilences()}
                  className="flex items-center gap-1.5 rounded-[9px] px-2.5 py-1 text-xs font-semibold cursor-pointer disabled:opacity-60"
                  style={{
                    background: "var(--accent-soft)",
                    color: "var(--accent)",
                    border: "1px solid var(--accent-ring)",
                  }}
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>{analyzing ? "Analyzing..." : "AI Remove Silences"}</span>
                </button>
                {[1, 1.25, 1.5, 2].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => onChange({ ...project, trim: { ...project.trim, speed: sp } })}
                    className="rounded-[8px] px-2 py-1 text-[11px] font-semibold tabular-nums cursor-pointer"
                    style={{
                      background: project.trim.speed === sp ? "var(--accent-soft)" : "var(--bg-well)",
                      color: project.trim.speed === sp ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    {sp}×
                  </button>
                ))}
                <button
                  type="button"
                  onClick={addZoomAtPlayhead}
                  className="ml-1 flex items-center gap-1 rounded-[9px] px-2.5 py-1 text-xs font-semibold cursor-pointer"
                  style={{
                    background: "var(--bg-well)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Zoom</span>
                </button>
              </div>
            </div>

            <div className="concentric-well relative p-2.5 space-y-2">
              {hoverScrub && (
                <div
                  className="pointer-events-none absolute -top-[124px] z-30 flex flex-col items-center gap-1 rounded-[12px] p-1.5 shadow-2xl"
                  style={{
                    left: `${Math.max(10, Math.min(90, hoverScrub.pct))}%`,
                    transform: "translateX(-50%)",
                    background: "var(--bg-elevated)",
                    border: "1px solid var(--border-strong)",
                  }}
                >
                  <canvas ref={hoverThumbCanvasRef} className="w-[144px] rounded-[7px] block" />
                  <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold tabular-nums">
                    <span>{formatTimecode(hoverScrub.ms)}</span>
                    {hoverScrub.title && (
                      <span className="truncate max-w-[110px]" style={{ color: "var(--text-muted)" }}>
                        · {hoverScrub.title}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div
                className="relative h-8 w-full cursor-pointer rounded-[8px] overflow-hidden"
                style={{ background: "var(--bg-card)", border: "1px solid var(--border-subtle)" }}
                onMouseMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                  const ms = f * totalDur;
                  setHoverScrub({
                    pct: f * 100,
                    ms,
                    title: chapterTitleAt(ms, project.chapters, project.zooms),
                  });
                }}
                onMouseLeave={() => setHoverScrub(null)}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                  seekTo(f * totalDur);
                }}
              >
                <div
                  className="absolute top-0 bottom-0 opacity-20"
                  style={{
                    left: `${(project.trim.start_ms / totalDur) * 100}%`,
                    width: `${((project.trim.end_ms - project.trim.start_ms) / totalDur) * 100}%`,
                    background: "var(--accent)",
                  }}
                />
                {project.trim.cuts.map(([c0, c1], idx) => (
                  <button
                    key={`${c0}-${c1}`}
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      keepPauseCut(idx);
                    }}
                    title="AI Cut silence — click to keep this pause"
                    className="absolute top-0 bottom-0 z-10 flex items-center justify-center bg-rose-500/45 border-x border-rose-400/70 cursor-pointer hover:bg-rose-500/65"
                    style={{
                      left: `${(c0 / totalDur) * 100}%`,
                      width: `${Math.max(1.5, ((c1 - c0) / totalDur) * 100)}%`,
                    }}
                  >
                    <Scissors className="h-2.5 w-2.5 text-white" />
                  </button>
                ))}
                {(project.chapters ?? []).map((ch) => (
                  <div
                    key={ch.t_ms}
                    className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/25"
                    style={{ left: `${(ch.t_ms / totalDur) * 100}%` }}
                  />
                ))}
                <div className="pointer-events-none absolute inset-0 flex items-center px-2.5 text-[10px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Video Track · Hover for frame preview
                  {project.trim.cuts.length > 0 ? " · Click red cuts to restore pause" : ""}
                </div>
                <div
                  className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5"
                  style={{ left: `${(uiPlayheadMs / totalDur) * 100}%`, background: "#ffffff" }}
                />
              </div>

              <div className="relative h-7 w-full rounded-[8px]" style={{ background: "var(--bg-card)" }}>
                {project.zooms.map((z) => {
                  const left = (z.start_ms / totalDur) * 100;
                  const width = Math.max(4, ((z.end_ms - z.start_ms) / totalDur) * 100);
                  const active = z.id === selectedZoomId;
                  return (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => {
                        setSelectedZoomId(z.id);
                        seekTo((z.start_ms + z.end_ms) / 2);
                      }}
                      className="absolute top-1 bottom-1 flex items-center justify-center gap-1 rounded-[7px] px-1.5 text-[10px] font-semibold cursor-pointer truncate"
                      style={{
                        left: `${left}%`,
                        width: `${width}%`,
                        background: active ? "var(--accent)" : "var(--accent-soft)",
                        color: active ? "var(--accent-fg)" : "var(--accent)",
                        border: active ? "1px solid rgba(255,255,255,0.45)" : "1px solid transparent",
                      }}
                    >
                      <Sparkles className="h-2.5 w-2.5 shrink-0" />
                      <span>{z.scale.toFixed(1)}×</span>
                    </button>
                  );
                })}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5"
                  style={{ left: `${(uiPlayheadMs / totalDur) * 100}%`, background: "#ffffff" }}
                />
              </div>
            </div>
          </section>
        </div>

        <aside className="concentric-card flex w-72 shrink-0 flex-col gap-3 overflow-y-auto p-3.5">
          <div className="concentric-well p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                <UserRound className="h-3.5 w-3.5" />
                Webcam & iPhone
              </span>
              <button
                type="button"
                onClick={() => updateWebcam({ enabled: !webcam.enabled })}
                className="rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer"
                style={{
                  background: webcam.enabled ? "rgba(16,185,129,0.18)" : "var(--bg-card)",
                  color: webcam.enabled ? "#10b981" : "var(--text-muted)",
                }}
              >
                {webcam.enabled ? "Visible" : "Off"}
              </button>
            </div>

            {webcam.enabled && (
              <>
                <div className="flex gap-1">
                  {(["circle", "squircle", "rounded"] as WebcamShape[]).map((sh) => (
                    <button
                      key={sh}
                      type="button"
                      onClick={() => updateWebcam({ shape: sh })}
                      className="flex-1 rounded-[8px] py-1 text-[11px] font-medium capitalize cursor-pointer"
                      style={{
                        background: webcam.shape === sh ? "var(--accent)" : "var(--bg-card)",
                        color: webcam.shape === sh ? "var(--accent-fg)" : "var(--text-secondary)",
                      }}
                    >
                      {sh}
                    </button>
                  ))}
                </div>

                {browserCams.length > 0 && (
                  <select
                    value={selectedCamId}
                    onChange={(e) => {
                      setSelectedCamId(e.target.value);
                      if (liveCamActive) void toggleLiveCam(e.target.value);
                    }}
                    className="w-full rounded-[8px] px-2 py-1.5 text-[11px] outline-none"
                    style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border-subtle)" }}
                  >
                    <option value="">Default camera</option>
                    {browserCams.map((c, idx) => (
                      <option key={c.deviceId || idx} value={c.deviceId}>
                        {c.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}

                <label className="block space-y-1 text-xs">
                  <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                    <span>Bubble Size</span>
                    <span className="tabular-nums">{Math.round(webcam.size * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={34}
                    value={Math.round(webcam.size * 100)}
                    onChange={(e) => updateWebcam({ size: Number(e.target.value) / 100 })}
                    className="w-full"
                  />
                </label>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateWebcam({ auto_shrink_on_zoom: !webcam.auto_shrink_on_zoom })}
                    className="flex-1 rounded-[8px] px-2 py-1.5 text-[11px] font-medium cursor-pointer"
                    style={{
                      background: webcam.auto_shrink_on_zoom ? "var(--accent-soft)" : "var(--bg-card)",
                      color: webcam.auto_shrink_on_zoom ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    Auto-Shrink
                  </button>
                  <button
                    type="button"
                    onClick={() => updateWebcam({ mirror: !webcam.mirror })}
                    title="Mirror webcam"
                    className="flex items-center justify-center rounded-[8px] px-2.5 py-1.5 text-[11px] cursor-pointer"
                    style={{
                      background: webcam.mirror ? "var(--accent-soft)" : "var(--bg-card)",
                      color: webcam.mirror ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleLiveCam()}
                    title="Connect live webcam or iPhone virtual camera"
                    className="flex items-center gap-1 rounded-[8px] px-2.5 py-1.5 text-[11px] font-medium cursor-pointer"
                    style={{
                      background: liveCamActive ? "rgba(16,185,129,0.18)" : "var(--bg-card)",
                      color: liveCamActive ? "#10b981" : "var(--text-secondary)",
                    }}
                  >
                    <Camera className="h-3 w-3" />
                    <span>{liveCamActive ? "Live" : "Cam"}</span>
                  </button>
                </div>

                <div
                  className="flex items-start gap-1.5 rounded-[8px] p-2 text-[10px] leading-snug"
                  style={{ background: "var(--bg-card)", color: "var(--text-muted)" }}
                >
                  <Smartphone className="h-3.5 w-3.5 shrink-0 mt-0.5" style={{ color: "var(--accent)" }} />
                  <span>
                    iPhone Cam: run <code className="font-mono">reaper iphone-cam --url …</code>
                    {cameraInv?.has_usbmuxd ? " (USB iproxy ready)" : ""}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="concentric-well p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Scene Transitions
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(["cut", "fade", "dissolve", "zoom-punch"] as TransitionStyle[]).map((tr) => (
                <button
                  key={tr}
                  type="button"
                  onClick={() => onChange({ ...project, transition: tr })}
                  className="rounded-[8px] py-1.5 text-[11px] font-medium capitalize cursor-pointer"
                  style={{
                    background: transition === tr ? "var(--accent)" : "var(--bg-card)",
                    color: transition === tr ? "var(--accent-fg)" : "var(--text-secondary)",
                  }}
                >
                  {tr.replace("-", " ")}
                </button>
              ))}
            </div>
          </div>

          {selectedZoom && (
            <div className="concentric-well p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  Zoom Block
                </span>
                <button
                  type="button"
                  onClick={removeSelectedZoom}
                  className="text-rose-400 hover:text-rose-300 cursor-pointer"
                  title="Delete zoom block"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <label className="block space-y-1 text-xs">
                <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                  <span>Zoom Depth</span>
                  <span className="tabular-nums">{selectedZoom.scale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={120}
                  max={250}
                  value={Math.round(selectedZoom.scale * 100)}
                  onChange={(e) => updateSelectedZoom({ scale: Number(e.target.value) / 100 })}
                  className="w-full"
                />
              </label>
              <div className="flex gap-1">
                {(["quick", "smooth", "mellow"] as EasingStyle[]).map((ease) => (
                  <button
                    key={ease}
                    type="button"
                    onClick={() => updateSelectedZoom({ easing: ease })}
                    className="flex-1 rounded-[8px] py-1 text-[11px] font-medium capitalize cursor-pointer"
                    style={{
                      background: selectedZoom.easing === ease ? "var(--accent)" : "var(--bg-card)",
                      color: selectedZoom.easing === ease ? "var(--accent-fg)" : "var(--text-secondary)",
                    }}
                  >
                    {ease}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="concentric-well p-3 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Studio Motion
            </div>
            <button
              type="button"
              onClick={() => onChange({ ...project, smooth_cursor: !project.smooth_cursor })}
              className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-2 text-xs cursor-pointer"
              style={{ background: "var(--bg-card)" }}
            >
              <span className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                Smooth Spring Cursor
              </span>
              <span className="font-semibold" style={{ color: project.smooth_cursor ? "#10b981" : "var(--text-muted)" }}>
                {project.smooth_cursor ? "On" : "Off"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...project, click_ripples: !project.click_ripples })}
              className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-2 text-xs cursor-pointer"
              style={{ background: "var(--bg-card)" }}
            >
              <span className="flex items-center gap-2">
                <MousePointerClick className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                Click Ripples
              </span>
              <span className="font-semibold" style={{ color: project.click_ripples ? "#10b981" : "var(--text-muted)" }}>
                {project.click_ripples ? "On" : "Off"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...project, show_keystrokes: !project.show_keystrokes })}
              className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-2 text-xs cursor-pointer"
              style={{ background: "var(--bg-card)" }}
            >
              <span className="flex items-center gap-2">
                <Keyboard className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                Keystroke HUD
              </span>
              <span className="font-semibold" style={{ color: project.show_keystrokes ? "#10b981" : "var(--text-muted)" }}>
                {project.show_keystrokes ? "On" : "Off"}
              </span>
            </button>
          </div>

          <div className="concentric-well p-3 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Backdrop & Frame
            </div>
            <div className="grid grid-cols-4 gap-2">
              {BACKDROP_PRESETS.map((b) => (
                <button
                  key={b.preset_id}
                  type="button"
                  title={b.label}
                  onClick={() => onChange({ ...project, backdrop: { ...b } })}
                  className="h-8 rounded-[9px] cursor-pointer hover:scale-105"
                  style={{
                    background: backdropCss(b),
                    boxShadow:
                      project.backdrop.preset_id === b.preset_id
                        ? "0 0 0 2px var(--bg-well), 0 0 0 4px var(--accent)"
                        : "inset 0 0 0 1px rgba(255,255,255,0.12)",
                  }}
                />
              ))}
            </div>
            <label className="block space-y-1 text-xs">
              <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Padding</span>
                <span className="tabular-nums">{project.frame.padding}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={96}
                value={project.frame.padding}
                onChange={(e) => onChange({ ...project, frame: { ...project.frame, padding: Number(e.target.value) } })}
                className="w-full"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Corner Radius</span>
                <span className="tabular-nums">{project.frame.radius}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                value={project.frame.radius}
                onChange={(e) => onChange({ ...project, frame: { ...project.frame, radius: Number(e.target.value) } })}
                className="w-full"
              />
            </label>
          </div>
        </aside>
      </div>
    </div>
  );
}
