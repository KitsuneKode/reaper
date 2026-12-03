import { Mic, Music, RotateCcw, Sparkles, ZoomIn } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  type PointerEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { Hint } from "../../components/hint";
import { formatTimecode } from "../../lib/spring";
import type {
  ChapterMarker,
  MonitorSwitch,
  VideoTrimRange,
  VoiceOverClip,
  ZoomKeyframe,
} from "../../lib/types";
import { LiveWaveform } from "@/components/ui/live-waveform";
import { type TakeActions, TakeMenu } from "./TakeMenu";
import {
  activeTakes,
  takeLabel,
  takeLanes,
  takeLength,
  takeName,
  takeSpan,
  takesInGroup,
} from "./voiceover";
import { WAVE_H } from "./constants";
import {
  buildRuler,
  dragZoomRange,
  filmTiles,
  filmTileWidth,
  pctOf,
  rulerLabel,
  type ZoomBounds,
  type ZoomDragMode,
} from "./timeline";

export interface TrackGeometry {
  totalDur: number;
  trackWidth: number;
  trimStartPx: number;
  trimWidthPx: number;
}

export const TimelineRuler = memo(function TimelineRuler({
  totalDur,
  trackWidth,
  chapters,
  switches,
  transitionMs,
}: {
  totalDur: number;
  trackWidth: number;
  chapters: ChapterMarker[];
  switches: MonitorSwitch[];
  transitionMs: number;
}) {
  const ruler = useMemo(() => buildRuler(totalDur, trackWidth), [totalDur, trackWidth]);
  return (
    <div className="ve-ruler" aria-hidden="true">
      <svg className="ve-ruler-ticks" width={trackWidth} height={24} aria-hidden="true">
        <path d={ruler.minorD} className="ve-tick-minor" shapeRendering="crispEdges" />
        <path d={ruler.majorD} className="ve-tick-major" shapeRendering="crispEdges" />
      </svg>
      {ruler.labels.map((t) => (
        <span
          key={t}
          className="ve-ruler-label mono tnum"
          style={{ left: `calc(${pctOf(t, totalDur)} + 4px)` }}
        >
          {rulerLabel(t)}
        </span>
      ))}
      {chapters.slice(1).map((ch) => (
        <Hint key={ch.t_ms} label={ch.title}>
          <span className="ve-ruler-chapter" style={{ left: pctOf(ch.t_ms, totalDur) }} />
        </Hint>
      ))}
      {switches.map((sw) => (
        <Hint
          key={`m-${sw.t_ms}`}
          label={`${sw.from_monitor} → ${sw.to_monitor} at ${formatTimecode(sw.t_ms)}`}
        >
          <span
            className="ve-ruler-monitor"
            style={{
              left: pctOf(sw.t_ms, totalDur),
              width: `max(4px, ${pctOf(transitionMs, totalDur)})`,
            }}
          />
        </Hint>
      ))}
    </div>
  );
});

function FilmStrip({
  tiles,
  tileW,
  prefix,
  className,
  style,
}: {
  tiles: (string | null)[];
  tileW: number;
  prefix: string;
  className: string;
  style?: CSSProperties;
}) {
  return (
    <div className={className} style={style} aria-hidden="true">
      {tiles.map((src, i) => (
        <span
          key={`${prefix}-${Math.round((i / Math.max(1, tiles.length)) * 10000)}`}
          className="ve-film-tile"
          style={{ width: tileW, backgroundImage: src ? `url(${src})` : undefined }}
        />
      ))}
    </div>
  );
}

type TrimSide = "start" | "end";

const TRIM_COPY: Record<TrimSide, { label: string; title: string; className: string }> = {
  start: {
    label: "Trim start",
    title: "Drag to trim the start (I sets it at the playhead)",
    className: "ve-trim is-start",
  },
  end: {
    label: "Trim end",
    title: "Drag to trim the end (O sets it at the playhead)",
    className: "ve-trim is-end",
  },
};

export interface TrimHandlers {
  msAtClientX: (clientX: number) => number;
  onPreview: (side: TrimSide, ms: number) => void;
  onCommit: (side: TrimSide, ms: number) => void;
  onCancel: () => void;
  onNudge: (side: TrimSide, stepMs: number) => void;
  onGrab: () => void;
}

interface TrimDrag {
  id: number;
  ms: number | null;
}

function TrimHandle({
  side,
  ms,
  handlers,
}: {
  side: TrimSide;
  ms: number;
  handlers: TrimHandlers;
}) {
  const dragRef = useRef<TrimDrag | null>(null);
  const copy = TRIM_COPY[side];
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag?.id !== e.pointerId) return;
    dragRef.current = null;
    if (drag.ms === null) handlers.onCancel();
    else handlers.onCommit(side, drag.ms);
  };
  const cancel = (e: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.id !== e.pointerId) return;
    dragRef.current = null;
    handlers.onCancel();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    handlers.onNudge(side, (e.shiftKey ? 1000 : 100) * (e.key === "ArrowRight" ? 1 : -1));
  };
  return (
    <Hint label={copy.title}>
      <button
        type="button"
        className={copy.className}
        aria-label={`${copy.label} ${formatTimecode(ms)}. Arrow keys nudge.`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { id: e.pointerId, ms: null };
          handlers.onGrab();
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (drag?.id !== e.pointerId) return;
          drag.ms = handlers.msAtClientX(e.clientX);
          handlers.onPreview(side, drag.ms);
        }}
        onPointerUp={release}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onKeyDown={onKeyDown}
      />
    </Hint>
  );
}

export const VideoTrackRow = memo(function VideoTrackRow({
  width,
  height,
  trim,
  geo,
  frames,
  switches,
  handlers,
  onRestoreCut,
}: {
  width: number;
  height: number;
  trim: VideoTrimRange;
  geo: TrackGeometry;
  frames: string[];
  switches: MonitorSwitch[];
  handlers: TrimHandlers;
  onRestoreCut: (idx: number) => void;
}) {
  const { totalDur, trackWidth, trimStartPx, trimWidthPx } = geo;
  const tileW = filmTileWidth(width, height);
  const tiles = useMemo(() => filmTiles(trackWidth, tileW, frames), [trackWidth, tileW, frames]);
  return (
    <div className="ve-track ve-track-video" role="group" aria-label="Video track">
      <FilmStrip tiles={tiles} tileW={tileW} prefix="ghost" className="ve-film is-ghost" />
      <div className="ve-clip" style={{ left: trimStartPx, width: trimWidthPx }}>
        <FilmStrip
          tiles={tiles}
          tileW={tileW}
          prefix="clip"
          className="ve-film"
          style={{ width: trackWidth, transform: `translate3d(${-trimStartPx}px,0,0)` }}
        />
        <TrimHandle side="start" ms={trim.start_ms} handlers={handlers} />
        <TrimHandle side="end" ms={trim.end_ms} handlers={handlers} />
      </div>
      {switches.map((sw) => (
        <span
          key={`mv-${sw.t_ms}`}
          className="ve-monitor-mark"
          style={{ left: pctOf(sw.t_ms, totalDur) }}
          aria-hidden="true"
        >
          <span className="ve-monitor-label">{sw.to_monitor}</span>
        </span>
      ))}
      {trim.cuts.map(([c0, c1], idx) => (
        <Hint key={`${c0}-${c1}`} label="Cut pause · click to restore">
          <button
            type="button"
            className="ve-cut"
            style={{ left: pctOf(c0, totalDur), width: `max(8px, ${pctOf(c1 - c0, totalDur)})` }}
            aria-label={`Restore pause ${formatTimecode(c0)} to ${formatTimecode(c1)}`}
            onClick={() => onRestoreCut(idx)}
          >
            <RotateCcw strokeWidth={2} />
          </button>
        </Hint>
      ))}
      {(trim.speed_ramps ?? []).map((r) => (
        <Hint
          key={r.id}
          label={`Speed ramp ${r.speed}× (${formatTimecode(r.start_ms)}–${formatTimecode(r.end_ms)})`}
        >
          <span
            className="ve-monitor-mark"
            style={{
              left: pctOf(r.start_ms, totalDur),
              width: `max(18px, ${pctOf(Math.max(1, r.end_ms - r.start_ms), totalDur)})`,
            }}
            aria-hidden="true"
          >
            <span className="ve-monitor-label tnum">{r.speed}×</span>
          </span>
        </Hint>
      ))}
    </div>
  );
});

export const AudioTrackRow = memo(function AudioTrackRow({
  label,
  geo,
  wave,
  muted,
  cuts,
}: {
  label: string;
  geo: TrackGeometry;
  wave: { d: string; w: number } | null;
  muted: boolean;
  cuts: [number, number][];
}) {
  return (
    <div className="ve-track ve-track-audio" role="group" aria-label="Voice and system audio track">
      <div
        className="ve-audio-pill"
        data-muted={muted ? "true" : "false"}
        style={{ left: geo.trimStartPx, width: geo.trimWidthPx }}
      >
        <span className="ve-pill-head">
          <span className="ve-pill-icon">
            <Mic strokeWidth={2.25} aria-hidden="true" />
          </span>
          <span className="truncate">{label}</span>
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
      {cuts.map(([c0, c1]) => (
        <span
          key={`a-${c0}-${c1}`}
          className="ve-cut-shade"
          style={{ left: pctOf(c0, geo.totalDur), width: pctOf(c1 - c0, geo.totalDur) }}
        />
      ))}
    </div>
  );
});

interface ZoomDrag {
  pointerId: number;
  mode: ZoomDragMode;
  originX: number;
  msPerPx: number;
  moved: boolean;
}

const DRAG_SLOP_PX = 3;

function ZoomPill({
  zoom,
  active,
  totalDur,
  bounds,
  msPerPx,
  onSelect,
  onChange,
}: {
  zoom: ZoomKeyframe;
  active: boolean;
  totalDur: number;
  bounds: ZoomBounds;
  msPerPx: number;
  onSelect: (z: ZoomKeyframe) => void;
  onChange: (id: string, patch: Partial<ZoomKeyframe>) => void;
}) {
  const Icon = zoom.auto ? Sparkles : ZoomIn;
  const dragRef = useRef<ZoomDrag | null>(null);
  const [draft, setDraft] = useState<{ start_ms: number; end_ms: number } | null>(null);
  const range = draft ?? zoom;

  const begin = (mode: ZoomDragMode) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, mode, originX: e.clientX, msPerPx, moved: false };
  };

  const move = (e: PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.originX;
    if (!d.moved && Math.abs(dx) < DRAG_SLOP_PX) return;
    d.moved = true;
    setDraft(dragZoomRange(zoom, d.mode, dx * d.msPerPx, bounds));
  };

  const end = (e: PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!d.moved) {
      setDraft(null);
      onSelect(zoom);
      return;
    }
    const next = dragZoomRange(zoom, d.mode, (e.clientX - d.originX) * d.msPerPx, bounds);
    setDraft(null);
    onChange(zoom.id, { ...next, auto: false });
  };

  const cancel = () => {
    dragRef.current = null;
    setDraft(null);
  };

  const nudge = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    const step = (e.shiftKey ? 1000 : 100) * (e.key === "ArrowLeft" ? -1 : 1);
    const mode: ZoomDragMode = e.altKey ? "end" : "move";
    onChange(zoom.id, { ...dragZoomRange(zoom, mode, step, bounds), auto: false });
  };

  return (
    <button
      type="button"
      className="ve-zoom-pill"
      data-dragging={draft ? "true" : undefined}
      aria-pressed={active}
      aria-label={`${zoom.auto ? "Auto zoom" : "Zoom"} ${zoom.scale.toFixed(1)}× from ${formatTimecode(range.start_ms)} to ${formatTimecode(range.end_ms)}. Drag to move, drag an edge to resize, arrow keys nudge.`}
      style={{
        left: pctOf(range.start_ms, totalDur),
        width: pctOf(Math.max(1, range.end_ms - range.start_ms), totalDur),
      }}
      onPointerDown={begin("move")}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(zoom);
          return;
        }
        nudge(e);
      }}
    >
      <span
        className="ve-zoom-edge"
        data-edge="start"
        aria-hidden="true"
        onPointerDown={begin("start")}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
      />
      <Icon strokeWidth={2.25} aria-hidden="true" />
      <span className="tnum">{zoom.scale.toFixed(1)}×</span>
      <span
        className="ve-zoom-edge"
        data-edge="end"
        aria-hidden="true"
        onPointerDown={begin("end")}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
      />
    </button>
  );
}

export const ZoomTrackRow = memo(function ZoomTrackRow({
  zooms,
  geo,
  bounds,
  musicName,
  ducked,
  selectedId,
  onSelect,
  onChange,
  onClear,
}: {
  zooms: ZoomKeyframe[];
  geo: TrackGeometry;
  bounds: ZoomBounds;
  musicName: string;
  ducked: boolean;
  selectedId: string | null;
  onSelect: (z: ZoomKeyframe) => void;
  onChange: (id: string, patch: Partial<ZoomKeyframe>) => void;
  onClear: () => void;
}) {
  const msPerPx = geo.totalDur / Math.max(1, geo.trackWidth);
  return (
    <div
      className="ve-track ve-track-zoom"
      data-tour="zooms"
      data-music={musicName ? "true" : "false"}
      role="group"
      aria-label="Zoom and music track"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClear();
      }}
    >
      {zooms.length === 0 && !musicName && (
        <span className="ve-track-hint">Press Z to add a zoom at the playhead</span>
      )}
      {musicName && (
        <Hint label={`${musicName}${ducked ? " · auto-ducked under voice" : ""}`}>
          <span
            className="ve-music"
            data-ducked={ducked ? "true" : "false"}
            style={{ left: geo.trimStartPx, width: geo.trimWidthPx }}
          >
            <Music strokeWidth={2.5} aria-hidden="true" />
          </span>
        </Hint>
      )}
      {zooms.map((z) => (
        <ZoomPill
          key={z.id}
          zoom={z}
          active={z.id === selectedId}
          totalDur={geo.totalDur}
          bounds={bounds}
          msPerPx={msPerPx}
          onSelect={onSelect}
          onChange={onChange}
        />
      ))}
    </div>
  );
});

export function VoiceOverTrackRow({
  clips,
  trim,
  geo,
  live,
  analyser,
  muted,
  actions,
}: {
  clips: VoiceOverClip[];
  trim: VideoTrimRange;
  geo: TrackGeometry;
  live: { startMs: number; lengthMs: number } | null;
  analyser: AnalyserNode | null;
  muted: boolean;
  actions: TakeActions;
}) {
  const shown = useMemo(() => activeTakes(clips), [clips]);
  const lanes = useMemo(() => takeLanes(shown, trim), [shown, trim]);
  const liveSpan = live
    ? takeSpan({ start_ms: live.startMs, duration_ms: live.lengthMs }, trim)
    : null;
  return (
    <div
      className="ve-track ve-track-vo"
      role="group"
      aria-label="Voice-over track"
      data-lanes={[...lanes.values()].includes(1) ? "2" : "1"}
      data-muted={muted ? "true" : undefined}
    >
      {shown.map((c) => {
        const span = takeSpan(c, trim);
        const group = takesInGroup(clips, c.id);
        return (
          <div
            key={c.id}
            className="ve-vo-pill"
            data-lane={lanes.get(c.id) ?? 0}
            style={{
              left: pctOf(span.srcStart, geo.totalDur),
              width: pctOf(Math.max(1, span.srcEnd - span.srcStart), geo.totalDur),
            }}
          >
            <Mic strokeWidth={2.25} aria-hidden="true" />
            <span className="truncate">
              {takeName(c, group.length)} · {takeLabel(takeLength(c))}
            </span>
            <TakeMenu clip={c} group={group} actions={actions} />
          </div>
        );
      })}
      {liveSpan && (
        <div
          className="ve-vo-pill"
          data-live="true"
          aria-hidden="true"
          style={{
            left: pctOf(liveSpan.srcStart, geo.totalDur),
            width: pctOf(Math.max(1, liveSpan.srcEnd - liveSpan.srcStart), geo.totalDur),
          }}
        >
          <Mic strokeWidth={2.25} />
          <LiveWaveform
            active
            analyser={analyser}
            mode="scrolling"
            className="ve-vo-wave"
            height={16}
            barWidth={2}
            barGap={1}
            barRadius={1}
            fadeEdges={false}
            historySize={120}
          />
        </div>
      )}
    </div>
  );
}
