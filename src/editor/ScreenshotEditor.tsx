import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  MousePointer2,
  MoveUpRight,
  Square,
  Highlighter,
  EyeOff,
  Hash,
  Type,
  Undo2,
  Trash2,
  Copy,
  Download,
  Check,
  AlertCircle,
} from "lucide-react";
import type { AnnotationItem, AnnotationTool, FrameStyle, ScreenshotProject } from "../lib/types";
import { BACKDROP_PRESETS, backdropCss } from "../lib/presets";
import { exportPng, mediaUrl } from "../lib/bridge";
import { gradientVector } from "../lib/spring";

interface ScreenshotEditorProps {
  project: ScreenshotProject;
  onChange: (next: ScreenshotProject) => void;
  onBack: () => void;
}

const TOOLS: { id: AnnotationTool; label: string; Icon: typeof MousePointer2 }[] = [
  { id: "select", label: "Select & Move", Icon: MousePointer2 },
  { id: "arrow", label: "Arrow", Icon: MoveUpRight },
  { id: "rect", label: "Frame Box", Icon: Square },
  { id: "highlight", label: "Highlight", Icon: Highlighter },
  { id: "blur", label: "Redact / Blur", Icon: EyeOff },
  { id: "step", label: "Step Counter", Icon: Hash },
  { id: "text", label: "Text Callout", Icon: Type },
];

const COLORS = ["#2563eb", "#10b981", "#f43f5e", "#f59e0b", "#7c3aed", "#ffffff"];

function drawDemoArtwork(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#f4f6fb";
  ctx.fillRect(0, 0, w * 0.22, h);
  ctx.fillStyle = "#e5e9f2";
  ctx.fillRect(w * 0.22, 0, 1, h);

  ctx.fillStyle = "#111827";
  ctx.font = `600 ${Math.round(h * 0.036)}px Inter, sans-serif`;
  ctx.fillText("Releases", w * 0.26, h * 0.11);

  ctx.fillStyle = "#6b7280";
  ctx.font = `500 ${Math.round(h * 0.02)}px Inter, sans-serif`;
  ctx.fillText("reaper/studio · main", w * 0.26, h * 0.145);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(w * 0.26, h * 0.19, w * 0.68, h * 0.34, 18);
  ctx.fill();
  ctx.stroke();

  const stages = ["Build", "Test", "Rehearse", "Ship"];
  stages.forEach((s, i) => {
    const cx = w * (0.34 + i * 0.165);
    const cy = h * 0.35;
    if (i < stages.length - 1) {
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + 22, cy);
      ctx.lineTo(cx + w * 0.165 - 22, cy);
      ctx.stroke();
    }
    ctx.fillStyle = i < 3 ? "#eff6ff" : "#ecfdf5";
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = i < 3 ? "#2563eb" : "#10b981";
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#334155";
    ctx.font = `600 ${Math.round(h * 0.02)}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(s, cx, cy + 40);
  });
  ctx.textAlign = "left";

  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.roundRect(w * 0.26, h * 0.58, w * 0.68, h * 0.30, 18);
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.stroke();

  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.roundRect(w * 0.65, h * 0.72, w * 0.24, h * 0.085, 14);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${Math.round(h * 0.022)}px Inter, sans-serif`;
  ctx.fillText("Ship to production", w * 0.685, h * 0.772);
}

export function ScreenshotEditor({ project, onChange, onBack }: ScreenshotEditorProps) {
  const [tool, setTool] = useState<AnnotationTool>("arrow");
  const [color, setColor] = useState("#2563eb");
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AnnotationItem | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number } | null>(null);
  const [banner, setBanner] = useState<{ text: string; error?: boolean } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const artCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const resolvedImgSrc = mediaUrl(project.image_path);

  useEffect(() => {
    const canvas = artCanvasRef.current;
    if (!canvas || resolvedImgSrc) return;
    canvas.width = project.width;
    canvas.height = project.height;
    const ctx = canvas.getContext("2d");
    if (ctx) drawDemoArtwork(ctx, project.width, project.height);
  }, [resolvedImgSrc, project.width, project.height]);

  const toNorm = useCallback((clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { x: 0.5, y: 0.5 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height))),
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    const p = toNorm(e.clientX, e.clientY);
    if (tool === "select") {
      setSelectedId(null);
      return;
    }
    if (tool === "step") {
      const nextStep = project.annotations.filter((a) => a.kind === "step").length + 1;
      const item: AnnotationItem = {
        id: `ann-${Date.now()}`,
        kind: "step",
        x1: p.x,
        y1: p.y,
        x2: p.x,
        y2: p.y,
        color,
        stroke_width: strokeWidth,
        step_number: nextStep,
      };
      onChange({ ...project, annotations: [...project.annotations, item] });
      setSelectedId(item.id);
      return;
    }
    if (tool === "text") {
      const label = window.prompt("Callout text:", "Shipped with Reaper");
      if (!label) return;
      const item: AnnotationItem = {
        id: `ann-${Date.now()}`,
        kind: "text",
        x1: p.x,
        y1: p.y,
        x2: p.x,
        y2: p.y,
        color,
        stroke_width: strokeWidth,
        text: label,
      };
      onChange({ ...project, annotations: [...project.annotations, item] });
      setSelectedId(item.id);
      return;
    }
    setDraft({
      id: `ann-${Date.now()}`,
      kind: tool,
      x1: p.x,
      y1: p.y,
      x2: p.x,
      y2: p.y,
      color,
      stroke_width: strokeWidth,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const p = toNorm(e.clientX, e.clientY);
    if (draft) {
      setDraft({ ...draft, x2: p.x, y2: p.y });
      return;
    }
    if (selectedId && dragOffset) {
      const target = project.annotations.find((a) => a.id === selectedId);
      if (!target) return;
      const w = target.x2 - target.x1;
      const h = target.y2 - target.y1;
      const nx1 = Math.max(0, Math.min(1, p.x - dragOffset.dx));
      const ny1 = Math.max(0, Math.min(1, p.y - dragOffset.dy));
      onChange({
        ...project,
        annotations: project.annotations.map((a) =>
          a.id === selectedId ? { ...a, x1: nx1, y1: ny1, x2: nx1 + w, y2: ny1 + h } : a
        ),
      });
    }
  };

  const handlePointerUp = () => {
    if (draft) {
      const dist = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1);
      if (dist > 0.015) {
        onChange({ ...project, annotations: [...project.annotations, draft] });
        setSelectedId(draft.id);
      }
      setDraft(null);
    }
    setDragOffset(null);
  };

  const handleUndo = () => {
    if (!project.annotations.length) return;
    onChange({ ...project, annotations: project.annotations.slice(0, -1) });
  };

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    onChange({ ...project, annotations: project.annotations.filter((a) => a.id !== selectedId) });
    setSelectedId(null);
  };

  const renderCompositeDataUrl = (): string => {
    const pad = Math.round(project.frame.padding * 1.4);
    const outW = project.width + pad * 2;
    const outH = project.height + pad * 2;
    const c = document.createElement("canvas");
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext("2d")!;

    if (project.backdrop.kind !== "transparent") {
      if (project.backdrop.kind === "solid") {
        ctx.fillStyle = project.backdrop.color_a;
      } else {
        const [gx0, gy0, gx1, gy1] = gradientVector(outW, outH, project.backdrop.angle);
        const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
        grad.addColorStop(0, project.backdrop.color_a);
        grad.addColorStop(0.52, project.backdrop.color_b);
        grad.addColorStop(1, project.backdrop.color_c);
        ctx.fillStyle = grad;
      }
      ctx.fillRect(0, 0, outW, outH);
    }

    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${project.frame.shadow * 0.65})`;
    ctx.shadowBlur = project.frame.shadow * 72;
    ctx.shadowOffsetY = project.frame.shadow * 26;
    ctx.beginPath();
    ctx.roundRect(pad, pad, project.width, project.height, project.frame.radius);
    ctx.fillStyle = "#0b0d12";
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, project.width, project.height, project.frame.radius);
    ctx.clip();

    const sourceDrawable: CanvasImageSource | null =
      resolvedImgSrc && imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0
        ? imgRef.current
        : artCanvasRef.current;

    if (sourceDrawable) {
      ctx.drawImage(sourceDrawable, pad, pad, project.width, project.height);
    }

    for (const a of project.annotations) {
      const x1 = pad + a.x1 * project.width;
      const y1 = pad + a.y1 * project.height;
      const x2 = pad + a.x2 * project.width;
      const y2 = pad + a.y2 * project.height;
      ctx.strokeStyle = a.color;
      ctx.fillStyle = a.color;
      ctx.lineWidth = a.stroke_width * 1.5;
      ctx.lineCap = "round";
      if (a.kind === "arrow") {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const head = 18;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang - 0.5), y2 - head * Math.sin(ang - 0.5));
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang + 0.5), y2 - head * Math.sin(ang + 0.5));
        ctx.stroke();
      } else if (a.kind === "rect") {
        ctx.beginPath();
        ctx.roundRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), 10);
        ctx.stroke();
      } else if (a.kind === "highlight") {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        ctx.restore();
      } else if (a.kind === "blur") {
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(rx, ry, rw, rh, 8);
        ctx.clip();
        if (sourceDrawable) {
          ctx.filter = "blur(16px)";
          ctx.drawImage(sourceDrawable, pad, pad, project.width, project.height);
          ctx.filter = "none";
          ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
          ctx.fillRect(rx, ry, rw, rh);
        } else {
          ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
          ctx.fillRect(rx, ry, rw, rh);
        }
        ctx.restore();
      } else if (a.kind === "step") {
        ctx.beginPath();
        ctx.arc(x1, y1, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 20px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(a.step_number || 1), x1, y1 + 1);
      } else if (a.kind === "text" && a.text) {
        ctx.font = "600 24px Inter, sans-serif";
        const tw = ctx.measureText(a.text).width + 24;
        ctx.beginPath();
        ctx.roundRect(x1, y1 - 20, tw, 40, 10);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textBaseline = "middle";
        ctx.fillText(a.text, x1 + 12, y1);
      }
    }
    ctx.restore();
    return c.toDataURL("image/png");
  };

  const handleExport = async (copy: boolean) => {
    try {
      const dataUrl = renderCompositeDataUrl();
      const res = await exportPng(dataUrl, `${project.id}.png`, copy);
      setBanner({ text: res.copied ? "Copied PNG to clipboard" : `Saved ${res.path || "PNG"}` });
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : "Export failed",
        error: true,
      });
    }
    window.setTimeout(() => setBanner(null), 3000);
  };

  const updateFrame = (patch: Partial<FrameStyle>) => {
    onChange({ ...project, frame: { ...project.frame, ...patch } });
  };

  const allAnnotations = draft ? [...project.annotations, draft] : project.annotations;

  return (
    <div className="concentric-shell flex h-full w-full flex-col gap-1.5 overflow-hidden">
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
              className="bg-transparent text-sm font-semibold outline-none w-64 max-w-full truncate"
            />
            <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Non-destructive vector screenshot · {project.width}×{project.height} · {project.annotations.length} annotations
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-0.5 rounded-full p-1"
          style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
        >
          {TOOLS.map(({ id, label, Icon }) => {
            const active = tool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTool(id)}
                title={label}
                className="relative flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                style={{ color: active ? "var(--accent-fg)" : "var(--text-secondary)" }}
              >
                {active && (
                  <motion.span
                    layoutId="shot-active-tool"
                    transition={{ type: "spring", stiffness: 520, damping: 34 }}
                    className="absolute inset-0 rounded-full"
                    style={{ background: "var(--accent)" }}
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
              </button>
            );
          })}
          <span className="h-4 w-px mx-1" style={{ background: "var(--border-subtle)" }} />
          <button
            type="button"
            onClick={handleUndo}
            title="Undo annotation"
            className="flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
            style={{ color: "var(--text-secondary)" }}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          {selectedId && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              title="Delete selected"
              className="flex h-8 w-8 items-center justify-center rounded-full cursor-pointer text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {banner && (
            <span
              className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
              style={{
                background: banner.error ? "rgba(244,63,94,0.16)" : "rgba(16,185,129,0.16)",
                color: banner.error ? "#f43f5e" : "#10b981",
              }}
            >
              {banner.error ? <AlertCircle className="h-3 w-3" /> : <Check className="h-3 w-3" />}
              {banner.text}
            </span>
          )}
          <button
            type="button"
            onClick={() => handleExport(true)}
            className="flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{ background: "var(--accent)", color: "var(--accent-fg)" }}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy PNG</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport(false)}
            className="flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-medium cursor-pointer"
            style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 gap-1.5 overflow-hidden">
        <div className="concentric-card flex flex-1 items-center justify-center overflow-hidden p-6">
          <div
            className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden"
            style={{
              background: backdropCss(project.backdrop),
              padding: project.frame.padding,
              borderRadius: Math.min(28, project.frame.radius + 8),
              transition: "padding 180ms var(--ease-out-expo), border-radius 180ms var(--ease-out-expo)",
            }}
          >
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative overflow-hidden select-none"
              style={{
                width: "min(680px, 60vw)",
                aspectRatio: `${project.width} / ${project.height}`,
                borderRadius: project.frame.radius,
                boxShadow: `0 ${Math.round(project.frame.shadow * 34)}px ${Math.round(
                  project.frame.shadow * 80
                )}px -12px rgba(0,0,0,${project.frame.shadow * 0.72}), 0 0 0 1px rgba(255,255,255,0.14)`,
                cursor: tool === "select" ? "default" : "crosshair",
              }}
            >
              {resolvedImgSrc ? (
                <img
                  ref={imgRef}
                  src={resolvedImgSrc}
                  crossOrigin="anonymous"
                  alt={project.title}
                  className="h-full w-full object-cover pointer-events-none"
                />
              ) : (
                <canvas ref={artCanvasRef} className="h-full w-full block pointer-events-none" />
              )}

              <svg
                viewBox="0 0 1000 625"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
              >
                <defs>
                  {COLORS.map((c) => (
                    <marker
                      key={c}
                      id={`arrow-${c.slice(1)}`}
                      markerWidth="6"
                      markerHeight="6"
                      refX="4.5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M0,0 L6,3 L0,6 Z" fill={c} />
                    </marker>
                  ))}
                </defs>
                {allAnnotations.map((a) => {
                  const x1 = a.x1 * 1000;
                  const y1 = a.y1 * 625;
                  const x2 = a.x2 * 1000;
                  const y2 = a.y2 * 625;
                  const selected = selectedId === a.id;
                  const onItemDown = (ev: React.PointerEvent) => {
                    if (tool !== "select") return;
                    ev.stopPropagation();
                    const p = toNorm(ev.clientX, ev.clientY);
                    setSelectedId(a.id);
                    setDragOffset({ dx: p.x - a.x1, dy: p.y - a.y1 });
                  };
                  if (a.kind === "arrow") {
                    return (
                      <line
                        key={a.id}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={a.color}
                        strokeWidth={a.stroke_width * 1.4}
                        strokeLinecap="round"
                        markerEnd={`url(#arrow-${a.color.slice(1)})`}
                        onPointerDown={onItemDown}
                        style={{
                          cursor: tool === "select" ? "move" : "crosshair",
                          filter: selected ? "drop-shadow(0 0 8px rgba(255,255,255,0.8))" : undefined,
                        }}
                      />
                    );
                  }
                  if (a.kind === "rect" || a.kind === "highlight" || a.kind === "blur") {
                    return (
                      <rect
                        key={a.id}
                        x={Math.min(x1, x2)}
                        y={Math.min(y1, y2)}
                        width={Math.max(8, Math.abs(x2 - x1))}
                        height={Math.max(8, Math.abs(y2 - y1))}
                        rx={10}
                        fill={
                          a.kind === "highlight"
                            ? `${a.color}44`
                            : a.kind === "blur"
                              ? "rgba(15,23,42,0.86)"
                              : "transparent"
                        }
                        stroke={a.kind === "rect" ? a.color : selected ? "#ffffff" : "transparent"}
                        strokeWidth={a.stroke_width}
                        onPointerDown={onItemDown}
                        style={{
                          cursor: tool === "select" ? "move" : "crosshair",
                          backdropFilter: a.kind === "blur" ? "blur(10px)" : undefined,
                        }}
                      />
                    );
                  }
                  if (a.kind === "step") {
                    return (
                      <g key={a.id} onPointerDown={onItemDown} style={{ cursor: tool === "select" ? "move" : "crosshair" }}>
                        <circle cx={x1} cy={y1} r={18} fill={a.color} stroke="#ffffff" strokeWidth={2.5} />
                        <text
                          x={x1}
                          y={y1 + 6}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="18"
                          fontWeight="700"
                        >
                          {a.step_number || 1}
                        </text>
                      </g>
                    );
                  }
                  if (a.kind === "text" && a.text) {
                    return (
                      <g key={a.id} onPointerDown={onItemDown} style={{ cursor: tool === "select" ? "move" : "crosshair" }}>
                        <rect x={x1} y={y1 - 18} width={Math.max(90, a.text.length * 10.5 + 24)} height={34} rx={10} fill={a.color} />
                        <text x={x1 + 12} y={y1 + 4} fill="#ffffff" fontSize="16" fontWeight="600">
                          {a.text}
                        </text>
                      </g>
                    );
                  }
                  return null;
                })}
              </svg>
            </div>
          </div>
        </div>

        <aside className="concentric-card flex w-72 shrink-0 flex-col gap-3 overflow-y-auto p-3.5">
          <div className="concentric-well p-3 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Annotation Ink
            </div>
            <div className="flex items-center justify-between">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className="h-6 w-6 rounded-full cursor-pointer border border-black/15"
                  style={{
                    background: c,
                    boxShadow: color === c ? `0 0 0 2px var(--bg-well), 0 0 0 4px ${c}` : "none",
                  }}
                />
              ))}
            </div>
            <label className="block space-y-1 text-xs">
              <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Stroke</span>
                <span className="tabular-nums">{strokeWidth}px</span>
              </div>
              <input
                type="range"
                min={2}
                max={10}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>

          <div className="concentric-well p-3 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Studio Backdrop
            </div>
            <div className="grid grid-cols-4 gap-2">
              {BACKDROP_PRESETS.map((b) => (
                <button
                  key={b.preset_id}
                  type="button"
                  title={b.label}
                  onClick={() => onChange({ ...project, backdrop: { ...b } })}
                  className="h-9 rounded-[10px] cursor-pointer transition-transform hover:scale-105"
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
          </div>

          <div className="concentric-well p-3 space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Concentric Frame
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
                onChange={(e) => updateFrame({ padding: Number(e.target.value) })}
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
                onChange={(e) => updateFrame({ radius: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Depth Shadow</span>
                <span className="tabular-nums">{Math.round(project.frame.shadow * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(project.frame.shadow * 100)}
                onChange={(e) => updateFrame({ shadow: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
          </div>
        </aside>
      </div>
    </div>
  );
}
