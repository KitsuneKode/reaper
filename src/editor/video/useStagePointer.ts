import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import { useTimeout } from "../../hooks/useTimeout";
import type { VideoProject } from "../../lib/types";
import { frameTiltAt, outputGeometry, untiltPoint, webcamRectAt } from "../composite";
import { HOLD_MS, TAP_SLOP_PX } from "./constants";
import { bubbleGrabOffset, bubblePositionAt, zoomFocusAt } from "./projectEdits";
import type { VideoEdits } from "./useVideoEdits";
import type { VideoPlayer } from "./useVideoPlayer";

type CanvasPointer = ReactPointerEvent<HTMLCanvasElement>;

interface PointerSession {
  id: number;
  x: number;
  y: number;
  t: number;
  moved: boolean;
  grab: { dx: number; dy: number } | null;
  bubble: { x: number; y: number } | null;
}

const AIM_CAMERA = { scale: 1, centerX: 0.5, centerY: 0.5 };

function toOutput(e: CanvasPointer, p: VideoProject) {
  const r = e.currentTarget.getBoundingClientRect();
  const g = outputGeometry(p);
  return {
    ox: ((e.clientX - r.left) / Math.max(1, r.width)) * g.outW,
    oy: ((e.clientY - r.top) / Math.max(1, r.height)) * g.outH,
    g,
  };
}

export function useStagePointer(player: VideoPlayer, edits: VideoEdits) {
  const { projectRef, playheadRef, aimRef, beginHold, endHold, holdSource, togglePlay } = player;
  const { previewWebcam, commitWebcam, cancelPreview, aimSelectedZoom } = edits;
  const sessionRef = useRef<PointerSession | null>(null);
  const holdTimer = useTimeout();

  useEffect(() => {
    const onBlur = () => {
      holdTimer.cancel();
      if (sessionRef.current?.bubble) cancelPreview();
      sessionRef.current = null;
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [cancelPreview, holdTimer]);

  const onPointerDown = (e: CanvasPointer) => {
    if (e.button !== 0) return;
    const { ox, oy } = toOutput(e, projectRef.current);
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = bubbleGrabOffset(webcamRectAt(projectRef.current, playheadRef.current), ox, oy);
    const t = performance.now();
    sessionRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t,
      moved: false,
      grab,
      bubble: null,
    };
    if (grab || aimRef.current) return;
    holdTimer.start(() => {
      const s = sessionRef.current;
      if (s && !s.moved) beginHold("pointer");
    }, HOLD_MS);
  };

  const onPointerMove = (e: CanvasPointer) => {
    const s = sessionRef.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) > TAP_SLOP_PX) {
      s.moved = true;
      holdTimer.cancel();
    }
    if (!s.grab || !s.moved) return;
    const { ox, oy, g } = toOutput(e, projectRef.current);
    s.bubble = bubblePositionAt(ox, oy, s.grab, g);
    previewWebcam(s.bubble);
  };

  const onPointerUp = (e: CanvasPointer) => {
    const s = sessionRef.current;
    sessionRef.current = null;
    holdTimer.cancel();
    if (!s || s.id !== e.pointerId) return;
    if (s.bubble) {
      commitWebcam(s.bubble);
      return;
    }
    if (holdSource() === "pointer") {
      endHold();
      return;
    }
    const isTap = !s.moved && performance.now() - s.t < HOLD_MS;
    if (!isTap || s.grab) return;
    if (aimRef.current) {
      const { ox, oy, g } = toOutput(e, projectRef.current);
      const flat = untiltPoint(frameTiltAt(projectRef.current, g, AIM_CAMERA), ox, oy);
      aimSelectedZoom(zoomFocusAt(flat.x, flat.y, g));
      return;
    }
    togglePlay();
  };

  const onPointerCancel = () => {
    if (sessionRef.current?.bubble) cancelPreview();
    sessionRef.current = null;
    holdTimer.cancel();
    if (holdSource() === "pointer") endHold();
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}
