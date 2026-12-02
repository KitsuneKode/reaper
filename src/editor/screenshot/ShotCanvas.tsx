import { type KeyboardEvent, useEffect, useRef } from "react";
import { useFitBox } from "../../hooks/useFitBox";
import type { AnnotationItem, AnnotationTool, ScreenshotProject } from "../../lib/types";
import { inkOn, renderShotComposite } from "../annotations";
import { AnnotationShape, SelectionOutline } from "./AnnotationShape";
import type { ShotDrawing } from "./useShotDrawing";

export interface ShotDims {
  W: number;
  H: number;
  pad: number;
  outW: number;
  outH: number;
  u: number;
}

interface ShotCanvasProps {
  project: ScreenshotProject;
  img: HTMLImageElement | null;
  dims: ShotDims;
  tool: AnnotationTool;
  color: string;
  selected: AnnotationItem | null;
  drawing: ShotDrawing;
}

const CURSORS: Partial<Record<AnnotationTool, string>> = { select: "default", text: "text" };

function shotInset(_el: HTMLElement, width: number): number {
  return width < 520 ? 16 : 48;
}

function TextEditor({
  drawing,
  dims,
  color,
}: {
  drawing: ShotDrawing;
  dims: ShotDims;
  color: string;
}) {
  const te = drawing.textEdit;
  if (!te) return null;
  const { W, H, pad, outW, outH } = dims;
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      drawing.commitText();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      drawing.cancelText();
    }
  };
  return (
    <div
      className="absolute z-10"
      style={{
        left: `${((pad + te.x * W) / outW) * 100}%`,
        top: `${((pad + te.y * H) / outH) * 100}%`,
        transform: "translateY(-50%)",
      }}
    >
      <input
        ref={drawing.textInputRef}
        value={te.value}
        onChange={(e) => drawing.setTextEdit({ ...te, value: e.target.value })}
        onKeyDown={onKeyDown}
        onBlur={drawing.commitText}
        placeholder="Label"
        aria-label="Label text"
        maxLength={240}
        className="h-8 min-w-[160px] max-w-[min(420px,70vw)] rounded-[8px] border-0 px-2.5 text-[13px] font-semibold outline-none"
        style={{ background: color, color: inkOn(color), boxShadow: "var(--shadow-pop)" }}
      />
    </div>
  );
}

export function ShotCanvas({
  project,
  img,
  dims,
  tool,
  color,
  selected,
  drawing,
}: ShotCanvasProps) {
  const { W, H, pad, outW, outH, u } = dims;
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const box = useFitBox(stageRef, outW, outH, shotInset);
  const radius = Math.max(0, Math.min(project.frame.radius, W / 2, H / 2));
  const clipId = `shot-clip-${project.id.replace(/[^\w-]/g, "")}`;
  const itemCursor = tool === "select" ? "move" : "crosshair";
  const editingId = drawing.textEdit?.id ?? null;
  const editingColor = project.annotations.find((a) => a.id === editingId)?.color ?? color;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || box.w === 0) return;
    let alive = true;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const draw = () => {
      if (!alive) return;
      renderShotComposite(c, project, img, Math.min(outW, Math.round(box.w * dpr)), {
        annotations: "redactions",
      });
    };
    draw();
    if ("fonts" in document) void document.fonts.ready.then(draw);
    return () => {
      alive = false;
    };
  }, [project, img, box.w, outW]);

  return (
    <div
      ref={stageRef}
      className="card stage relative flex h-[236px] shrink-0 items-center justify-center overflow-hidden sm:h-[312px] lg:h-auto lg:min-w-0 lg:flex-1"
    >
      <div className="relative" style={{ width: box.w, height: box.h }}>
        <canvas ref={canvasRef} className="block h-full w-full" />
        <svg
          ref={drawing.svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute select-none"
          style={{
            left: `${(pad / outW) * 100}%`,
            top: `${(pad / outH) * 100}%`,
            width: `${(W / outW) * 100}%`,
            height: `${(H / outH) * 100}%`,
            cursor: CURSORS[tool] ?? "crosshair",
            touchAction: "none",
            overflow: "hidden",
          }}
          role="img"
          aria-label={`Screenshot with ${project.annotations.length} marks`}
          onPointerDown={drawing.onStageDown}
          onPointerMove={drawing.onStageMove}
          onPointerUp={drawing.onStageUp}
          onPointerCancel={drawing.onStageCancel}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={0} y={0} width={W} height={H} rx={radius} />
            </clipPath>
          </defs>
          <rect x={0} y={0} width={W} height={H} fill="transparent" />
          <g clipPath={`url(#${clipId})`}>
            {drawing.visible
              .filter((a) => a.id !== editingId)
              .map((a) => (
                <AnnotationShape
                  key={a.id}
                  a={a}
                  W={W}
                  H={H}
                  u={u}
                  isDraft={drawing.draft?.id === a.id}
                  cursor={itemCursor}
                  onPointerDown={drawing.onItemDown(a)}
                  onEditText={drawing.editText}
                />
              ))}
            {selected && <SelectionOutline a={selected} W={W} H={H} u={u} />}
          </g>
        </svg>
        <TextEditor drawing={drawing} dims={dims} color={editingColor} />
      </div>
    </div>
  );
}
