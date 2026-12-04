import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { chapterTitleAt, formatTimecode } from "../../lib/spring";
import { drawVideoComposite, outputGeometry } from "../composite";
import { HOVER_GAP, HOVER_W } from "./constants";
import { type FilmSprite, spriteTileAt, spriteTileRect } from "./media";
import { createSeekQueue, type SeekQueue } from "./seekQueue";
import { clampTimelineZoom, wheelZoomAnchor, zoomToFit } from "./timeline";
import type { VideoPlayer } from "./useVideoPlayer";

export function useTrackLayout(player: VideoPlayer) {
  const { trackWidthRef, tlScrollRef, tlZoomRef, playheadRef, projectRef, syncUi } = player;
  const tracksRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<{ frac: number; offset: number } | "playhead" | null>(null);
  const [trackWidth, setTrackWidth] = useState(800);
  const [tlZoom, setTlZoom] = useState(1);

  useLayoutEffect(() => {
    const el = tracksRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w <= 0) return;
      trackWidthRef.current = w;
      setTrackWidth(w);
      const sc = tlScrollRef.current;
      const anchor = anchorRef.current;
      if (anchor && sc) {
        anchorRef.current = null;
        if (anchor === "playhead") {
          const x = (playheadRef.current / Math.max(1, projectRef.current.duration_ms)) * w;
          sc.scrollLeft = Math.max(0, x - sc.clientWidth / 2);
        } else {
          sc.scrollLeft = Math.max(0, anchor.frac * w - anchor.offset);
        }
      }
      syncUi(playheadRef.current);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncUi, trackWidthRef, tlScrollRef, playheadRef, projectRef]);

  const applyZoom = useCallback(
    (z: number, anchor: { frac: number; offset: number } | "playhead") => {
      const next = clampTimelineZoom(z);
      if (next === tlZoomRef.current) return;
      tlZoomRef.current = next;
      anchorRef.current = anchor;
      setTlZoom(next);
    },
    [tlZoomRef],
  );

  const setTimelineZoom = useCallback((z: number) => applyZoom(z, "playhead"), [applyZoom]);

  const fitTimelineTo = useCallback(
    (startMs: number, endMs: number) => {
      const total = Math.max(1, projectRef.current.duration_ms);
      const sc = tlScrollRef.current;
      const anchor = { frac: (startMs + endMs) / 2 / total, offset: (sc?.clientWidth ?? 0) / 2 };
      const next = zoomToFit(startMs, endMs, total, tlZoomRef.current);
      if (next !== tlZoomRef.current) {
        applyZoom(next, anchor);
      } else if (sc) {
        sc.scrollLeft = Math.max(0, anchor.frac * trackWidthRef.current - anchor.offset);
      }
    },
    [applyZoom, projectRef, tlScrollRef, tlZoomRef, trackWidthRef],
  );

  useEffect(() => {
    const sc = tlScrollRef.current;
    if (!sc) return;
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      const content = tracksRef.current;
      if (!content) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        acc += e.deltaY;
        if (Math.abs(acc) < 24) return;
        const dir = acc < 0 ? 1 : -1;
        acc = 0;
        const r = content.getBoundingClientRect();
        const anchor = wheelZoomAnchor(e.clientX, r, sc.getBoundingClientRect().left);
        applyZoom(tlZoomRef.current * (dir > 0 ? 1.25 : 0.8), anchor);
        return;
      }
      if (tlZoomRef.current <= 1 || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      sc.scrollLeft += e.deltaY;
    };
    sc.addEventListener("wheel", onWheel, { passive: false });
    return () => sc.removeEventListener("wheel", onWheel);
  }, [applyZoom, tlScrollRef, tlZoomRef]);

  const msAtClientX = useCallback(
    (clientX: number) => {
      const el = tracksRef.current;
      if (!el) return 0;
      const r = el.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
      return frac * Math.max(1, projectRef.current.duration_ms);
    },
    [projectRef],
  );

  return { tracksRef, trackWidth, tlZoom, setTimelineZoom, fitTimelineTo, msAtClientX };
}

export function useTimelineHover(
  player: VideoPlayer,
  msAtClientX: (clientX: number) => number,
  filmstrip: FilmSprite | null,
) {
  const { projectRef, webcamVideoRef } = player;
  const panelRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const spriteRef = useRef(filmstrip);
  const rafRef = useRef(0);
  const msRef = useRef(0);

  const sizeCanvas = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return null;
    const g = outputGeometry(projectRef.current);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round((HOVER_W - 8) * dpr);
    const h = Math.round((w * g.outH) / g.outW);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
      c.style.width = `${HOVER_W - 8}px`;
      c.style.height = `${Math.round(h / dpr)}px`;
    }
    return c;
  }, [projectRef]);

  const draw = useCallback(() => {
    rafRef.current = 0;
    const c = sizeCanvas();
    if (!c) return;
    const p = projectRef.current;
    const sprite = spriteRef.current;
    const tile = sprite ? spriteTileAt(sprite, msRef.current) : 0;
    const still = sprite
      ? {
          source: sprite.image,
          region: spriteTileRect(sprite, tile),
          atMs: tile * sprite.intervalMs,
        }
      : null;
    drawVideoComposite(c, p, msRef.current, { still, webcam: webcamVideoRef.current });
  }, [projectRef, sizeCanvas, webcamVideoRef]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const schedule = useCallback(() => {
    if (!rafRef.current) rafRef.current = requestAnimationFrame(draw);
  }, [draw]);

  const show = useCallback(
    (clientX: number) => {
      const panel = panelRef.current;
      const card = cardRef.current;
      if (!panel || !card) return;
      const pr = panel.getBoundingClientRect();
      const ms = msAtClientX(clientX);
      msRef.current = ms;
      const left = Math.max(pr.left + 6, Math.min(pr.right - HOVER_W - 6, clientX - HOVER_W / 2));
      sizeCanvas();
      const top = Math.max(6, pr.top - card.offsetHeight - HOVER_GAP);
      card.style.transform = `translate3d(${left}px,${top}px,0)`;
      card.classList.add("is-visible");
      if (timeRef.current) timeRef.current.textContent = formatTimecode(ms);
      if (titleRef.current)
        titleRef.current.textContent = chapterTitleAt(ms, projectRef.current.chapters, []) ?? "";
      schedule();
    },
    [msAtClientX, projectRef, schedule, sizeCanvas],
  );

  const hide = useCallback(() => cardRef.current?.classList.remove("is-visible"), []);

  useEffect(() => {
    spriteRef.current = filmstrip;
    if (cardRef.current?.classList.contains("is-visible")) schedule();
  }, [filmstrip, schedule]);

  return { panelRef, cardRef, canvasRef, timeRef, titleRef, show, hide };
}

type TrackPointer = ReactPointerEvent<HTMLDivElement>;

export function useTimelineScrub(
  player: VideoPlayer,
  msAtClientX: (clientX: number) => number,
  hover: { show: (clientX: number) => void; hide: () => void },
) {
  const { scrubRef, playingRef, setPlayingBoth, seekTo, syncUi, videoRef, projectRef } = player;
  const seekRef = useRef(seekTo);
  const queueRef = useRef<SeekQueue | null>(null);

  useEffect(() => {
    seekRef.current = seekTo;
  }, [seekTo]);

  useEffect(() => () => queueRef.current?.cancel(), []);

  const queue = () => {
    queueRef.current ??= createSeekQueue({
      frame: (cb) => requestAnimationFrame(cb),
      cancelFrame: (id) => cancelAnimationFrame(id),
      busy: () => Boolean(videoRef.current?.seeking),
      seek: (ms) => seekRef.current(ms),
      preview: (ms) => {
        const { trim } = projectRef.current;
        syncUi(Math.max(trim.start_ms, Math.min(trim.end_ms, ms)));
      },
    });
    return queueRef.current;
  };

  const onPointerDown = (e: TrackPointer) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubRef.current = { id: e.pointerId, wasPlaying: playingRef.current };
    if (playingRef.current) setPlayingBoth(false);
    hover.hide();
    queue().cancel();
    seekTo(msAtClientX(e.clientX));
  };

  const onPointerMove = (e: TrackPointer) => {
    if (scrubRef.current?.id === e.pointerId) {
      queue().request(msAtClientX(e.clientX));
      return;
    }
    if (e.pointerType === "mouse") hover.show(e.clientX);
  };

  const onPointerUp = (e: TrackPointer) => {
    const s = scrubRef.current;
    if (!s || s.id !== e.pointerId) return;
    queue().flush();
    scrubRef.current = null;
    if (s.wasPlaying) setPlayingBoth(true);
  };

  return { onPointerDown, onPointerMove, onPointerUp };
}
