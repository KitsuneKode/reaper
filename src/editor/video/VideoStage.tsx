import { Crosshair, FastForward, Rewind } from "lucide-react";
import { useEffect } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useFitBox } from "../../hooks/useFitBox";
import type { VideoProject, ZoomKeyframe } from "../../lib/types";
import type { OutputGeometry } from "../composite";
import { PreviewStats } from "./PreviewStats";
import { type PreviewQuality, previewCanvasWidth } from "./previewSettings";
import { RedactionOverlay } from "./RedactionOverlay";
import { SafeAreaOverlay } from "./SafeAreaOverlay";
import { aimViewportStyle } from "./timeline";
import type { MarkEdits } from "./useMarkEdits";
import type { VideoEdits } from "./useVideoEdits";
import type { VideoPlayer } from "./useVideoPlayer";
import { useStagePointer } from "./useStagePointer";

interface VideoStageProps {
  player: VideoPlayer;
  edits: VideoEdits;
  marks: MarkEdits;
  project: VideoProject;
  selectedMarkId: string | null;
  geo: OutputGeometry;
  aimZoom: ZoomKeyframe | null;
  format?: string | null;
  safeArea?: boolean;
  quality?: PreviewQuality;
  statsOpen?: boolean;
}

function stageInset(el: HTMLElement, width: number): number {
  if (document.fullscreenElement === el) return 0;
  return width < 520 ? 20 : 48;
}

export function VideoStage({
  player,
  edits,
  marks,
  project,
  selectedMarkId,
  geo,
  aimZoom,
  format,
  safeArea = false,
  quality = "auto",
  statsOpen = false,
}: VideoStageProps) {
  const { stageRef, canvasRef, playheadRef, renderAt } = player;
  const box = useFitBox(stageRef, geo.outW, geo.outH, stageInset);
  const pointer = useStagePointer(player, edits);
  const aim = aimZoom ? aimViewportStyle(aimZoom, geo) : null;
  const badge = player.comparing ? "Original recording" : player.holdFast ? "2×" : player.osd;
  const { dir: shuttleDir, rate: shuttleRate } = player.shuttleState;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || box.w === 0) return;
    c.width = previewCanvasWidth(box.w, window.devicePixelRatio, geo.outW, quality);
    c.height = Math.round((c.width * geo.outH) / geo.outW);
    renderAt(playheadRef.current);
  }, [box.w, geo.outW, geo.outH, quality, renderAt, canvasRef, playheadRef]);

  return (
    <div ref={stageRef} className="stage ve-stage">
      <div className="relative" style={{ width: box.w, height: box.h }}>
        <canvas
          ref={canvasRef}
          aria-label="Preview. Space plays, hold for 2×."
          className="ve-canvas"
          style={{ cursor: aim ? "crosshair" : "default", touchAction: "none" }}
          onPointerDown={pointer.onPointerDown}
          onPointerMove={pointer.onPointerMove}
          onPointerUp={pointer.onPointerUp}
          onPointerCancel={pointer.onPointerCancel}
          onLostPointerCapture={pointer.onPointerCancel}
          onDoubleClick={player.toggleFullscreen}
        />
        {aim && <div className="ve-aim" style={aim} />}
        <SafeAreaOverlay geo={geo} format={format} visible={safeArea && geo.safeActive} />
        {!player.playing && !player.comparing && (project.annotations?.length ?? 0) > 0 && (
          <RedactionOverlay
            player={player}
            project={project}
            geo={geo}
            selectedId={selectedMarkId}
            marks={marks}
            width={box.w}
          />
        )}
      </div>
      {shuttleDir !== 0 && (
        <div className="osd osd-shuttle" role="status">
          {shuttleDir < 0 ? (
            <Rewind className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <FastForward className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span className="sr-only">{shuttleDir < 0 ? "Reverse" : "Forward"}</span>
          <span>{shuttleRate}×</span>
        </div>
      )}
      {badge && (
        <div className="osd" style={{ transform: "translateX(-50%)" }}>
          {badge}
        </div>
      )}
      {aim && (
        <div className="osd" style={{ top: "auto", bottom: 14, transform: "translateX(-50%)" }}>
          <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
          Click where the zoom should land
        </div>
      )}
      {selectedMarkId && player.playing && (
        <div className="osd" style={{ top: "auto", bottom: 14, transform: "translateX(-50%)" }}>
          Pause to draw
        </div>
      )}
      {statsOpen && <PreviewStats player={player} />}
      {player.showSpinner && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-white">
          <Spinner className="size-6" />
        </div>
      )}
    </div>
  );
}
