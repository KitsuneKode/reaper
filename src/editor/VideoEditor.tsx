import { useEffect, useRef, useState } from "react";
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
} from "lucide-react";
import type { EasingStyle, ExportPreset, VideoProject, ZoomKeyframe } from "../lib/types";
import { BACKDROP_PRESETS, backdropCss } from "../lib/presets";
import { evaluateCamera, formatTimecode } from "../lib/spring";
import { exportVideoRemote } from "../lib/bridge";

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
  ctx.font = "600 22px Inter, sans-serif";
  ctx.fillText("Reaper Launch Studio", w * 0.24, 56);

  const pulse = 0.5 + 0.5 * Math.sin(tMs / 450);
  for (let i = 0; i < 3; i++) {
    const x = w * (0.24 + i * 0.245);
    ctx.fillStyle = "#171b27";
    ctx.beginPath();
    ctx.roundRect(x, 86, w * 0.225, 118, 16);
    ctx.fill();
    ctx.strokeStyle = i === 1 ? `rgba(59,130,246,${0.35 + pulse * 0.45})` : "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 13px Inter, sans-serif";
    ctx.fillText(["FPS Locked", "NVENC 10-bit", "Auto-Zoom"][i], x + 18, 118);

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 28px Inter, sans-serif";
    ctx.fillText(["120 fps", "AV1 HQ", "Spring"][i], x + 18, 162);
  }

  ctx.fillStyle = "#151924";
  ctx.beginPath();
  ctx.roundRect(w * 0.24, 226, w * 0.715, h - 266, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.stroke();

  const bars = 14;
  for (let i = 0; i < bars; i++) {
    const bx = w * 0.275 + i * ((w * 0.64) / bars);
    const bh = 46 + Math.sin(tMs / 500 + i * 0.6) * 32 + (i % 3) * 28;
    ctx.fillStyle = i === 9 ? "#10b981" : "#3b82f6";
    ctx.beginPath();
    ctx.roundRect(bx, h - 80 - bh, 22, bh, 6);
    ctx.fill();
  }
}

export function VideoEditor({ project, onChange, onBack }: VideoEditorProps) {
  const [playing, setPlaying] = useState(true);
  const [playheadMs, setPlayheadMs] = useState(project.trim.start_ms);
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(project.zooms[0]?.id ?? null);
  const [exportPreset, setExportPreset] = useState<ExportPreset>("sharp");
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const selectedZoom = project.zooms.find((z) => z.id === selectedZoomId) ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && (e.target as HTMLElement)?.tagName !== "INPUT") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(80, now - lastTs) * project.trim.speed;
      lastTs = now;

      setPlayheadMs((prev) => {
        let next = playing ? prev + dt : prev;
        if (next >= project.trim.end_ms) {
          next = project.trim.start_ms;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, project.trim.start_ms, project.trim.end_ms, project.trim.speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cw = 960;
    const ch = 540;
    canvas.width = cw;
    canvas.height = ch;

    const pad = project.frame.padding * 0.72;
    const fw = cw - pad * 2;
    const fh = ch - pad * 2;
    const samples = project.telemetry?.samples ?? [];
    const keys = project.telemetry?.keystrokes ?? [];
    const cam = evaluateCamera(playheadMs, project.zooms, samples, keys, project.smooth_cursor);

    if (project.backdrop.kind === "solid") {
      ctx.fillStyle = project.backdrop.color_a;
      ctx.fillRect(0, 0, cw, ch);
    } else {
      const grad = ctx.createLinearGradient(0, 0, cw, ch);
      grad.addColorStop(0, project.backdrop.color_a);
      grad.addColorStop(0.52, project.backdrop.color_b);
      grad.addColorStop(1, project.backdrop.color_c);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
    }

    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${project.frame.shadow * 0.75})`;
    ctx.shadowBlur = project.frame.shadow * 56;
    ctx.shadowOffsetY = project.frame.shadow * 20;
    ctx.beginPath();
    ctx.roundRect(pad, pad, fw, fh, project.frame.radius);
    ctx.fillStyle = "#0b0d12";
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, fw, fh, project.frame.radius);
    ctx.clip();

    const originX = pad + fw * cam.centerX;
    const originY = pad + fh * cam.centerY;
    ctx.translate(pad + fw * 0.5, pad + fh * 0.5);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-originX, -originY);

    ctx.translate(pad, pad);
    const vid = videoRef.current;
    if (vid && !project.demo_mode && vid.readyState >= 2) {
      ctx.drawImage(vid, 0, 0, fw, fh);
    } else {
      drawSyntheticAppFrame(ctx, fw, fh, playheadMs);
    }

    const cx = cam.cursorX * fw;
    const cy = cam.cursorY * fh;
    if (project.click_ripples && cam.rippleProgress !== null) {
      const r = 10 + cam.rippleProgress * 34;
      ctx.save();
      ctx.strokeStyle = `rgba(59, 130, 246, ${(1 - cam.rippleProgress) * 0.9})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const cs = project.cursor_scale;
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

    ctx.restore();

    if (project.show_keystrokes && cam.activeKeystroke) {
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
  }, [playheadMs, project]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!selectedZoom) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height));
    onChange({
      ...project,
      zooms: project.zooms.map((z) =>
        z.id === selectedZoom.id ? { ...z, target_x: nx, target_y: ny, auto: false } : z
      ),
    });
  };

  const addZoomAtPlayhead = () => {
    const start = Math.max(project.trim.start_ms, Math.round(playheadMs));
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
    setExporting(true);
    setExportNote(null);
    try {
      if (project.demo_mode || !project.video_path) {
        await new Promise((r) => setTimeout(r, 450));
        setExportNote(`Ready for NVENC ${exportPreset.toUpperCase()} export (record a live clip to encode)`);
      } else {
        const res = await exportVideoRemote(project.id, { preset: exportPreset, fps: project.fps });
        setExportNote(`Exported ${res.output_path}`);
      }
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const totalDur = Math.max(1, project.duration_ms);

  return (
    <div className="concentric-shell flex h-full w-full flex-col gap-1.5 overflow-hidden">
      {project.video_path && (
        <video ref={videoRef} src={project.video_path} className="hidden" muted playsInline />
      )}

      <header className="concentric-card flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 w-8 items-center justify-center rounded-[10px] cursor-pointer"
            style={{ background: "var(--bg-well)", color: "var(--text-secondary)" }}
            title="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <input
              value={project.title}
              onChange={(e) => onChange({ ...project, title: e.target.value })}
              className="bg-transparent text-sm font-semibold outline-none w-64"
            />
            <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {project.width}×{project.height} · {project.fps} fps · {project.zooms.length} smart zoom blocks
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {exportNote && (
            <span
              className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
              style={{ background: "rgba(16,185,129,0.15)", color: "#10b981" }}
            >
              <Check className="h-3 w-3" />
              {exportNote}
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
          <div className="concentric-card relative flex flex-1 items-center justify-center overflow-hidden p-4">
            <canvas
              ref={canvasRef}
              onClick={handleCanvasClick}
              title={selectedZoom ? "Click canvas to set zoom focal point" : undefined}
              className="max-h-full max-w-full rounded-[14px] shadow-2xl"
              style={{ cursor: selectedZoom ? "crosshair" : "default" }}
            />
            {selectedZoom && (
              <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                <Crosshair className="h-3 w-3 text-blue-400" />
                <span>Click preview to aim zoom ({selectedZoom.scale.toFixed(2)}×)</span>
              </div>
            )}
          </div>

          <section className="concentric-card flex flex-col gap-2.5 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="flex h-8 w-8 items-center justify-center rounded-[10px] cursor-pointer"
                  style={{ background: "var(--accent)", color: "var(--accent-fg)" }}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <span className="text-xs font-semibold tabular-nums">
                  {formatTimecode(playheadMs)}{" "}
                  <span style={{ color: "var(--text-muted)" }}>/ {formatTimecode(project.duration_ms)}</span>
                </span>
              </div>

              <div className="flex items-center gap-1.5">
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
                  className="ml-2 flex items-center gap-1 rounded-[9px] px-2.5 py-1 text-xs font-semibold cursor-pointer"
                  style={{ background: "var(--bg-well)", color: "var(--text-primary)", border: "1px solid var(--border-subtle)" }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Zoom</span>
                </button>
              </div>
            </div>

            <div className="concentric-well relative p-2.5 space-y-2">
              <div
                className="relative h-7 w-full cursor-pointer rounded-[8px] overflow-hidden"
                style={{ background: "var(--bg-card)", border: "1px solid var(--border-subtle)" }}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                  setPlayheadMs(f * totalDur);
                }}
              >
                <div
                  className="absolute top-0 bottom-0 opacity-25"
                  style={{
                    left: `${(project.trim.start_ms / totalDur) * 100}%`,
                    width: `${((project.trim.end_ms - project.trim.start_ms) / totalDur) * 100}%`,
                    background: "var(--accent)",
                  }}
                />
                <div className="absolute inset-0 flex items-center px-2.5 text-[10px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Video Track · Trim {formatTimecode(project.trim.start_ms)} – {formatTimecode(project.trim.end_ms)}
                </div>
                <div
                  className="absolute top-0 bottom-0 w-0.5"
                  style={{ left: `${(playheadMs / totalDur) * 100}%`, background: "#ffffff" }}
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
                        setPlayheadMs((z.start_ms + z.end_ms) / 2);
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
                  style={{ left: `${(playheadMs / totalDur) * 100}%`, background: "#ffffff" }}
                />
              </div>
            </div>
          </section>
        </div>

        <aside className="concentric-card flex w-72 shrink-0 flex-col gap-3 overflow-y-auto p-3.5">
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
                  className="h-8 rounded-[9px] cursor-pointer transition-transform hover:scale-105"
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
