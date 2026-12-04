import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import type { VideoAnnotation, VideoProject } from "../../lib/types";
import type { OutputGeometry } from "../composite";
import {
  dragRect,
  fromStage,
  type Handle,
  minSize,
  placementAt,
  type Rect,
  rectOf,
  stageCorners,
  toStage,
} from "./redactionPlacement";
import { REDACT_OPTIONS } from "../screenshot/constants";
import type { MarkEdits } from "./useMarkEdits";
import { usePlayheadValue } from "./usePlayheadValue";
import type { VideoPlayer } from "./useVideoPlayer";

interface Drag {
  pointerId: number;
  id: string;
  handle: Handle;
  u: number;
  v: number;
  rect: Rect;
  last: Rect | null;
}

const HANDLES: { handle: Exclude<Handle, "move">; u: number; v: number; cursor: string }[] = [
  { handle: "nw", u: 0, v: 0, cursor: "nwse-resize" },
  { handle: "n", u: 0.5, v: 0, cursor: "ns-resize" },
  { handle: "ne", u: 1, v: 0, cursor: "nesw-resize" },
  { handle: "e", u: 1, v: 0.5, cursor: "ew-resize" },
  { handle: "se", u: 1, v: 1, cursor: "nwse-resize" },
  { handle: "s", u: 0.5, v: 1, cursor: "ns-resize" },
  { handle: "sw", u: 0, v: 1, cursor: "nesw-resize" },
  { handle: "w", u: 0, v: 0.5, cursor: "ew-resize" },
];

const HANDLE_PX = 5;
const HIT_PX = 11;
const NUDGE = 0.005;
const NUDGE_FAR = 0.025;

const frameOf = (ms: number) => Math.round(ms);
const styleLabel = (m: VideoAnnotation) =>
  REDACT_OPTIONS.find((o) => o.value === (m.redact_style ?? "pixelate"))?.label ?? "Pixelate";

function pointsOf(corners: { x: number; y: number }[]) {
  return corners.map((c) => `${c.x},${c.y}`).join(" ");
}

/**
 * The hidden regions in view, drawn over the stage while paused: click one to select it,
 * drag it to move, drag a handle to resize. Boxes follow the camera, reframe and tilt, so a
 * box lands on the content under it, not on the frame.
 */
export function RedactionOverlay({
  player,
  project,
  geo,
  selectedId,
  marks,
  width,
}: {
  player: VideoPlayer;
  project: VideoProject;
  geo: OutputGeometry;
  selectedId: string | null;
  marks: MarkEdits;
  width: number;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<{ id: string; rect: Rect } | null>(null);
  const at = usePlayheadValue(player.playheadRef, frameOf, 0);
  const placement = useMemo(() => placementAt(project, at, geo), [project, at, geo]);
  const unit = geo.outW / Math.max(1, width);
  const visible = (project.annotations ?? []).filter(
    (m) =>
      m.kind === "blur" &&
      at >= m.start_ms &&
      at < m.end_ms &&
      (!placement.monitor || !m.monitor || m.monitor === placement.monitor),
  );

  const toPicture = useCallback(
    (e: PointerEvent<SVGElement>) => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r) return { u: 0, v: 0 };
      const x = ((e.clientX - r.left) / Math.max(1, r.width)) * geo.outW;
      const y = ((e.clientY - r.top) / Math.max(1, r.height)) * geo.outH;
      return fromStage(placement, x, y);
    },
    [geo.outH, geo.outW, placement],
  );

  const begin = (e: PointerEvent<SVGElement>, mark: VideoAnnotation, handle: Handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    if (mark.id !== selectedId) marks.selectMark(mark.id);
    const { u, v } = toPicture(e);
    dragRef.current = {
      pointerId: e.pointerId,
      id: mark.id,
      handle,
      u,
      v,
      rect: rectOf(mark),
      last: null,
    };
  };

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (d?.pointerId !== e.pointerId) return;
    const { u, v } = toPicture(e);
    const rect = dragRect(
      d.rect,
      d.handle,
      u - d.u,
      v - d.v,
      minSize(project.width),
      minSize(project.height),
    );
    d.last = rect;
    setDrag({ id: d.id, rect });
    marks.previewMarkRect(d.id, rect);
  };

  const end = (e: PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const d = dragRef.current;
    if (d?.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDrag(null);
    if (!d.last) return;
    if (cancelled) marks.cancelMarkPreview();
    else marks.commitMarkRect(d.id, d.last);
  };

  const nudge = (e: KeyboardEvent<SVGElement>, mark: VideoAnnotation) => {
    const step = e.shiftKey ? NUDGE_FAR : NUDGE;
    const dirs: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const dir = dirs[e.key];
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    const [x1, y1, x2, y2] = dragRect(
      rectOf(mark),
      e.altKey ? "se" : "move",
      dir[0],
      dir[1],
      minSize(project.width),
      minSize(project.height),
    );
    marks.updateMark(mark.id, { x1, y1, x2, y2 }, `mark:${mark.id}:rect`);
  };

  return (
    <svg
      ref={svgRef}
      className="ve-mark-layer"
      viewBox={`0 0 ${geo.outW} ${geo.outH}`}
      preserveAspectRatio="none"
      onPointerMove={move}
      onPointerUp={(e) => end(e, false)}
      onPointerCancel={(e) => end(e, true)}
      onLostPointerCapture={(e) => end(e, true)}
    >
      {visible.map((m) => {
        const rect = drag?.id === m.id ? drag.rect : rectOf(m);
        const corners = stageCorners(placement, rect);
        const selected = m.id === selectedId;
        const style = styleLabel(m).toLowerCase();
        return (
          <g key={m.id} data-selected={selected ? "true" : undefined}>
            <polygon className="ve-mark-under" points={pointsOf(corners)} />
            <polygon
              className="ve-mark-box"
              points={pointsOf(corners)}
              tabIndex={0}
              role="button"
              data-arrow-keys=""
              aria-pressed={selected}
              aria-label={`Hidden region, ${style}. Drag to move it, drag a handle to resize. Arrow keys move it, Alt+arrows resize it.`}
              onPointerDown={(e) => begin(e, m, "move")}
              onKeyDown={(e) => nudge(e, m)}
              onFocus={() => {
                if (!selected) marks.selectMark(m.id);
              }}
            />
            {selected &&
              HANDLES.map((h) => {
                const c = toStage(
                  placement,
                  rect[0] + h.u * (rect[2] - rect[0]),
                  rect[1] + h.v * (rect[3] - rect[1]),
                );
                return (
                  <g key={h.handle} style={{ cursor: h.cursor }}>
                    <circle className="ve-mark-handle" cx={c.x} cy={c.y} r={HANDLE_PX * unit} />
                    <circle
                      className="ve-mark-hit"
                      cx={c.x}
                      cy={c.y}
                      r={HIT_PX * unit}
                      onPointerDown={(e) => begin(e, m, h.handle)}
                    />
                  </g>
                );
              })}
          </g>
        );
      })}
    </svg>
  );
}
