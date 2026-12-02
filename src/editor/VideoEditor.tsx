import { useCallback, useMemo, useState } from "react";
import { useFlash } from "../hooks/useFlash";
import type { VideoProject } from "../lib/types";
import type { EditorNote } from "./video/ExportControls";
import { initialPlayheadFrom } from "./video/projectEdits";
import { useInspectorLayout } from "./video/useInspectorLayout";
import { useLiveCamera } from "./video/useLiveCamera";
import { useVideoAssets, useVideoSources } from "./video/useVideoAssets";
import { useVideoEdits } from "./video/useVideoEdits";
import { useVideoHistory } from "./video/useVideoHistory";
import { useVideoKeyboard } from "./video/useVideoKeyboard";
import { useVideoPlayer } from "./video/useVideoPlayer";
import { useVideoTasks } from "./video/useVideoTasks";
import { useZoomSelection } from "./video/useZoomSelection";
import { VideoHeader } from "./video/VideoHeader";
import { VideoInspector } from "./video/VideoInspector";
import { VideoMedia } from "./video/VideoMedia";
import { VideoStage } from "./video/VideoStage";
import { VideoTimeline } from "./video/VideoTimeline";
import { VideoTransport } from "./video/VideoTransport";
import { deriveVideoView } from "./video/view";

interface VideoEditorProps {
  project: VideoProject;
  onChange: (next: VideoProject) => void;
  onFlushSave?: (id: string) => Promise<number | undefined>;
  onBack: () => void;
  onExported?: (path: string) => void;
  canReveal?: boolean;
}

function readStoredPlayhead(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function VideoEditor({
  project,
  onChange,
  onFlushSave,
  onBack,
  onExported,
  canReveal = false,
}: VideoEditorProps) {
  const storageKey = `reaper:playhead:${project.id}`;
  const demo = Boolean(project.demo_mode);
  const [initialPlayhead] = useState(() =>
    initialPlayheadFrom(readStoredPlayhead(storageKey), project.trim, demo),
  );
  const view = useMemo(() => deriveVideoView(project), [project]);
  const layout = useInspectorLayout();
  const { setTab } = layout;
  const focusMotion = useCallback(() => setTab("motion"), [setTab]);
  const selection = useZoomSelection(project.zooms);
  const sources = useVideoSources(project);
  const player = useVideoPlayer({
    project,
    initialPlayhead,
    storageKey,
    mixAudioSrc: sources.mixAudioSrc,
    aimActive: selection.aimActive,
  });
  const { value: note, show: flashNote } = useFlash<EditorNote>();
  const showNote = useCallback(
    (next: EditorNote) => flashNote(next, next.error ? 6000 : next.revealPath ? 8000 : 4000),
    [flashNote],
  );
  const history = useVideoHistory(player.projectRef, onChange, player.flashOsd);
  const edits = useVideoEdits({
    player,
    selection,
    updateProject: history.updateProject,
    onFocusMotion: focusMotion,
  });
  const tasks = useVideoTasks({
    projectRef: player.projectRef,
    updateProject: history.updateProject,
    showNote,
    bumpMix: sources.bumpMix,
  });
  const assets = useVideoAssets(project, sources.videoSrc);
  const camera = useLiveCamera({
    webcamVideoRef: player.webcamVideoRef,
    onConnected: () => {
      if (!view.webcam.enabled) edits.updateWebcam({ enabled: true });
    },
    onDisconnected: () => player.renderAt(player.playheadRef.current),
    onError: (text) => showNote({ text, error: true }),
  });

  useVideoKeyboard({
    undo: history.undo,
    redo: history.redo,
    togglePlay: player.togglePlay,
    beginHold: player.beginHold,
    endHold: player.endHold,
    holdSource: player.holdSource,
    playhead: () => player.playheadRef.current,
    seekTo: player.seekTo,
    flashOsd: player.flashOsd,
    volume: player.currentVolume,
    setVolume: (v) => player.setVolumeBoth(v),
    togglePip: () => void player.togglePip(),
    toggleMute: player.toggleMute,
    toggleFullscreen: player.toggleFullscreen,
    setTrimPoint: edits.setTrimPoint,
    cutAtPlayhead: edits.cutAtPlayhead,
    addZoomAtPlayhead: edits.addZoomAtPlayhead,
    deleteSelectedZoom: edits.deleteSelectedZoom,
    escape: edits.escape,
  });

  return (
    <div className="ve" data-inspector={layout.visible ? "open" : "closed"}>
      <VideoMedia
        player={player}
        sources={sources}
        liveCamActive={camera.active}
        monitorTracks={view.monitorTracks}
        demo={demo}
      />
      <VideoHeader
        project={project}
        history={history}
        note={note}
        canReveal={canReveal}
        inspectorOpen={layout.open}
        onToggleInspector={() => layout.setOpen((o) => !o)}
        onBack={onBack}
        onNote={showNote}
        onFlushSave={onFlushSave}
        onExported={onExported}
      />
      <div className="ve-body">
        <section className="ve-player" aria-label="Player">
          <VideoStage
            player={player}
            edits={edits}
            geo={view.geo}
            aimZoom={selection.aimActive ? selection.selectedZoom : null}
          />
          <VideoTransport
            player={player}
            project={project}
            initialPlayhead={initialPlayhead}
            onSpeedChange={(speed) => history.updateProject({ trim: { ...project.trim, speed } })}
          />
        </section>
        <VideoInspector
          visible={layout.visible}
          tab={layout.tab}
          onTabChange={layout.setTab}
          context={{
            project,
            view,
            edits,
            selection,
            player,
            camera,
            tasks,
            frames: assets.frames,
          }}
        />
        <VideoTimeline
          project={project}
          view={view}
          player={player}
          selection={selection}
          edits={edits}
          tasks={tasks}
          peaks={assets.peaks}
          frames={assets.frames}
          videoSrc={sources.videoSrc}
        />
      </div>
    </div>
  );
}
