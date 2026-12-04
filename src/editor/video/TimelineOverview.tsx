import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { formatTimecode } from "../../lib/spring";
import type { ChapterMarker, VideoTrimRange, ZoomKeyframe } from "../../lib/types";
import {
  buildOverviewWavePath,
  computeViewportWindow,
  scrollLeftFromOverviewClick,
} from "./overviewGeometry";
import { usePlayheadValue } from "./usePlayheadValue";

interface TimelineOverviewProps {
  durationMs: number;
  trim: VideoTrimRange;
  zooms: ZoomKeyframe[];
  chapters: ChapterMarker[];
  peaks: number[] | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  playheadRef: RefObject<number>;
  playheadElRef: RefObject<HTMLDivElement | null>;
  onSeek: (ms: number) => void;
}

interface DragSession {
  pointerId: number;
  mode: "pan" | "scrub";
  downX: number;
  grabOffset: number;
  moved: boolean;
}

const WAVE_BARS = 120;
const WAVE_W = 1200;
const WAVE_H = 16;
const DRAG_SLOP_PX = 3;
const FULL_VIEW_PCT = 99.5;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function spanStyle(startMs: number, endMs: number, dur: number) {
  const left = clamp01(startMs / dur) * 100;
  const right = clamp01(endMs / dur) * 100;
  return { left: `${left}%`, width: `${Math.max(0.4, right - left)}%` };
}

const wholeSecond = (ms: number) => Math.round(ms / 1000) * 1000;

function ratioAt(e: PointerEvent<HTMLDivElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  return clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
}

function readWindow(sc: HTMLDivElement | null) {
  if (!sc) return { leftPct: 0, widthPct: 100 };
  return computeViewportWindow(sc.scrollLeft, sc.clientWidth, sc.scrollWidth);
}

/** Keeps the viewport box on the scroll position without re-rendering the timeline. */
function useViewportBox(
  scrollRef: RefObject<HTMLDivElement | null>,
  boxRef: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    const sc = scrollRef.current;
    const box = boxRef.current;
    if (!sc || !box) return;
    const place = () => {
      const { leftPct, widthPct } = readWindow(sc);
      const zoomed = widthPct < FULL_VIEW_PCT;
      box.hidden = !zoomed;
      if (!zoomed) return;
      box.style.left = `${leftPct}%`;
      box.style.width = `${Math.max(2, widthPct)}%`;
    };
    place();
    sc.addEventListener("scroll", place, { passive: true });
    const ro = new ResizeObserver(place);
    ro.observe(sc);
    if (sc.firstElementChild) ro.observe(sc.firstElementChild);
    return () => {
      sc.removeEventListener("scroll", place);
      ro.disconnect();
    };
  }, [scrollRef, boxRef]);
}

function OverviewShades({ trim, dur }: { trim: VideoTrimRange; dur: number }) {
  const startPct = clamp01(trim.start_ms / dur) * 100;
  const endPct = clamp01(trim.end_ms / dur) * 100;
  return (
    <>
      {startPct > 0.1 && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-shade"
          style={{ width: `${startPct}%` }}
        />
      )}
      {endPct < 99.9 && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 bg-shade"
          style={{ width: `${100 - endPct}%` }}
        />
      )}
      {trim.cuts.map(([start, end]) => (
        <div
          key={`${start}-${end}`}
          className="pointer-events-none absolute inset-y-0 bg-shade"
          style={spanStyle(start, end, dur)}
        />
      ))}
    </>
  );
}

function OverviewMarks({
  zooms,
  chapters,
  dur,
}: {
  zooms: ZoomKeyframe[];
  chapters: ChapterMarker[];
  dur: number;
}) {
  return (
    <>
      {zooms.map((z) => (
        <div
          key={z.id}
          className="pointer-events-none absolute bottom-0.5 h-1 rounded-full bg-ve-zoom"
          style={spanStyle(z.start_ms, z.end_ms, dur)}
        />
      ))}
      {chapters.map((ch) => (
        <div
          key={`${ch.t_ms}-${ch.title}`}
          className="pointer-events-none absolute top-1 size-1 -translate-x-1/2 rounded-full bg-ink-3"
          style={{ left: `${clamp01(ch.t_ms / dur) * 100}%` }}
        />
      ))}
    </>
  );
}

/**
 * The whole take in one strip above the tracks: loudness, trims and cuts, zooms and
 * chapters, the part of a zoomed timeline in view, and the playhead. Click or drag to
 * seek; drag the view box to pan.
 */
export const TimelineOverview = memo(function TimelineOverview({
  durationMs,
  trim,
  zooms,
  chapters,
  peaks,
  scrollRef,
  playheadRef,
  playheadElRef,
  onSeek,
}: TimelineOverviewProps) {
  const dragRef = useRef<DragSession | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dur = Math.max(1, durationMs);
  const wavePath = useMemo(() => buildOverviewWavePath(peaks, WAVE_BARS, WAVE_W, WAVE_H), [peaks]);
  useViewportBox(scrollRef, boxRef);
  const nowMs = usePlayheadValue(playheadRef, wholeSecond, 0);

  const centreOn = (ratio: number) => {
    const sc = scrollRef.current;
    if (sc) sc.scrollLeft = scrollLeftFromOverviewClick(ratio, sc.clientWidth, sc.scrollWidth);
  };
  const seekRatio = (ratio: number) => {
    centreOn(ratio);
    onSeek(Math.round(ratio * durationMs));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = ratioAt(e);
    const { leftPct, widthPct } = readWindow(scrollRef.current);
    const pct = ratio * 100;
    const inBox = widthPct < FULL_VIEW_PCT && pct >= leftPct && pct <= leftPct + widthPct;
    const session = { pointerId: e.pointerId, downX: e.clientX, moved: false };
    if (inBox) {
      const centre = (leftPct + widthPct / 2) / 100;
      dragRef.current = { ...session, mode: "pan", grabOffset: ratio - centre };
      return;
    }
    dragRef.current = { ...session, mode: "scrub", grabOffset: 0 };
    seekRatio(ratio);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== e.pointerId) return;
    if (Math.abs(e.clientX - drag.downX) > DRAG_SLOP_PX) drag.moved = true;
    const ratio = ratioAt(e);
    if (drag.mode === "scrub") seekRatio(ratio);
    else if (drag.moved) centreOn(clamp01(ratio - drag.grabOffset));
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (drag.mode === "pan" && !drag.moved) seekRatio(ratioAt(e));
  };

  const onPointerCancel = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = playheadRef.current;
    const step = e.shiftKey ? 5000 : 1000;
    const targets: Record<string, number> = {
      ArrowLeft: at - step,
      ArrowRight: at + step,
      PageDown: at - 10_000,
      PageUp: at + 10_000,
      Home: 0,
      End: durationMs,
    };
    const next = targets[e.key];
    if (next === undefined) return;
    e.preventDefault();
    seekRatio(clamp01(Math.round(next) / dur));
  };

  return (
    <div className="ve-tl-overview">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Whole take"
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs)}
        aria-valuenow={nowMs}
        aria-valuetext={formatTimecode(nowMs)}
        className="relative h-6 w-full cursor-pointer touch-none overflow-hidden rounded-md bg-well inset-ring inset-ring-line select-none outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
        onKeyDown={onKeyDown}
      >
        {wavePath && (
          <svg
            className="ve-tl-overview-wave pointer-events-none absolute inset-x-0 bottom-0 h-4 w-full"
            viewBox={`0 0 ${WAVE_W} ${WAVE_H}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={wavePath} />
          </svg>
        )}
        <OverviewShades trim={trim} dur={dur} />
        <OverviewMarks zooms={zooms} chapters={chapters} dur={dur} />
        <div
          ref={boxRef}
          hidden
          className="pointer-events-none absolute inset-y-0 rounded-md bg-primary-soft inset-ring inset-ring-primary-line"
        />
        <div
          ref={playheadElRef}
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary"
        />
      </div>
    </div>
  );
});
