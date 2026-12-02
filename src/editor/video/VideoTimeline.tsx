import { useMemo } from "react";
import { fileName } from "../../lib/files";
import type { VideoProject } from "../../lib/types";
import { HOVER_W } from "./constants";
import { buildWave, silenceSummary } from "./timeline";
import {
  AudioTrackRow,
  TimelineRuler,
  type TrackGeometry,
  type TrimHandlers,
  VideoTrackRow,
  VoiceOverTrackRow,
  ZoomTrackRow,
} from "./TimelineTracks";
import { TimelineToolbar } from "./TimelineToolbar";
import { useTimelineHover, useTimelineScrub, useTrackLayout } from "./useTimeline";
import type { VideoEdits } from "./useVideoEdits";
import type { VideoPlayer } from "./useVideoPlayer";
import type { VideoTasks } from "./useVideoTasks";
import { useVoiceOver, useVoiceOverPlayback } from "./useVoiceOver";
import type { ZoomSelection } from "./useZoomSelection";
import type { VideoView } from "./view";

interface VideoTimelineProps {
  project: VideoProject;
  view: VideoView;
  player: VideoPlayer;
  selection: ZoomSelection;
  edits: VideoEdits;
  tasks: VideoTasks;
  peaks: number[] | null;
  frames: string[];
  videoSrc: string | null;
}

function audioLabelOf(project: VideoProject): string {
  return project.audio_tracks?.length ? project.audio_tracks.join(" + ") : "Voice · System audio";
}

export function VideoTimeline({
  project,
  view,
  player,
  selection,
  edits,
  tasks,
  peaks,
  frames,
  videoSrc,
}: VideoTimelineProps) {
  const layout = useTrackLayout(player);
  const voice = useVoiceOver({ player, edits });
  const takes = project.audio_mix?.voiceovers ?? [];
  useVoiceOverPlayback(takes, player, voice.phase.kind === "idle" && !project.preview_audio_path);
  const liveTake =
    voice.phase.kind === "recording"
      ? {
          startMs: voice.phase.startMs,
          lengthMs: voice.elapsed * Math.max(0.25, project.trim.speed),
        }
      : null;
  const showVoiceTrack = takes.length > 0 || voice.phase.kind !== "idle";
  const hover = useTimelineHover(player, layout.msAtClientX);
  const scrub = useTimelineScrub(player, layout.msAtClientX, hover);
  const { trim } = project;
  const { totalDur } = view;
  const { trackWidth } = layout;
  const geo: TrackGeometry = {
    totalDur,
    trackWidth,
    trimStartPx: (trim.start_ms / totalDur) * trackWidth,
    trimWidthPx: Math.max(1, ((trim.end_ms - trim.start_ms) / totalDur) * trackWidth),
  };
  const wave = useMemo(
    () => buildWave(peaks, geo.trimWidthPx, trim, totalDur),
    [peaks, geo.trimWidthPx, trim, totalDur],
  );
  const trimHandlers: TrimHandlers = {
    msAtClientX: layout.msAtClientX,
    onTrim: edits.applyTrimEdge,
    onNudge: (side, step) => {
      const t = player.projectRef.current.trim;
      edits.applyTrimEdge(side, (side === "start" ? t.start_ms : t.end_ms) + step);
    },
    onGrab: () => player.setPlayingBoth(false),
  };

  return (
    <section
      ref={hover.panelRef}
      className="ve-timeline"
      data-voice={showVoiceTrack ? "true" : undefined}
      aria-label="Timeline"
    >
      {videoSrc && (
        <video
          ref={hover.videoRef}
          src={videoSrc}
          crossOrigin="anonymous"
          className="hidden"
          muted
          playsInline
          preload="auto"
          onSeeked={hover.onVideoSeeked}
        />
      )}
      <div ref={hover.cardRef} className="tl-hover" style={{ width: HOVER_W }} aria-hidden="true">
        <canvas ref={hover.canvasRef} />
        <div className="tl-hover-meta">
          <span ref={hover.timeRef} className="mono" />
          <span ref={hover.titleRef} className="truncate ink-3" />
        </div>
      </div>

      <TimelineToolbar
        edits={edits}
        tasks={tasks}
        hasSelection={selection.selectedZoom !== null}
        summary={silenceSummary(trim, Boolean(project.demo_mode))}
        tlZoom={layout.tlZoom}
        onZoom={layout.setTimelineZoom}
        voice={voice}
      />

      <div className="ve-tl-body">
        <div ref={player.tlScrollRef} className="ve-tl-scroll">
          <div
            ref={layout.tracksRef}
            className="ve-tl-content"
            style={{ width: `${layout.tlZoom * 100}%` }}
            onPointerDown={scrub.onPointerDown}
            onPointerMove={scrub.onPointerMove}
            onPointerUp={scrub.onPointerUp}
            onPointerCancel={scrub.onPointerUp}
            onPointerLeave={hover.hide}
          >
            <TimelineRuler
              geo={geo}
              chapters={project.chapters ?? []}
              switches={view.monitorSwitches}
              transitionMs={view.monitorTransitionMs}
            />
            <VideoTrackRow
              project={project}
              geo={geo}
              frames={frames}
              switches={view.monitorSwitches}
              trim={trimHandlers}
              onRestoreCut={edits.restoreCut}
            />
            <AudioTrackRow
              label={audioLabelOf(project)}
              geo={geo}
              wave={wave}
              muted={player.muted}
              cuts={trim.cuts}
            />
            {showVoiceTrack && (
              <VoiceOverTrackRow clips={takes} geo={geo} live={liveTake} onRemove={voice.remove} />
            )}
            <ZoomTrackRow
              zooms={project.zooms}
              geo={geo}
              musicName={fileName(view.audioMix.music_path)}
              ducked={view.audioMix.auto_duck_music}
              selectedId={selection.selectedId}
              onSelect={edits.selectZoom}
              onChange={edits.updateZoom}
              onClear={selection.clearSelection}
            />
            <div ref={player.playheadElRef} className="ve-playhead" />
          </div>
        </div>
      </div>
    </section>
  );
}
