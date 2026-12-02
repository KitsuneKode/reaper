import { useCallback, useMemo, useRef } from "react";
import { formatTimecode } from "../../lib/spring";
import {
  type AudioMixConfig,
  DEFAULT_AUDIO_MIX,
  DEFAULT_WEBCAM,
  type FrameStyle,
  type VideoProject,
  type VideoTrimRange,
  type WebcamConfig,
  type ZoomKeyframe,
} from "../../lib/types";
import {
  applyVideoPatch,
  cutsWithPauseAt,
  insertZoom,
  trimAtPlayhead,
  trimEdgeAt,
  zoomAtPlayhead,
} from "./projectEdits";
import type { VideoPlayer } from "./useVideoPlayer";
import type { ZoomSelection } from "./useZoomSelection";

interface EditsDeps {
  player: VideoPlayer;
  selection: ZoomSelection;
  updateProject: (patch: Partial<VideoProject>) => void;
  onFocusMotion: () => void;
}

const TRIM_REJECT: Record<"in" | "out", string> = {
  in: "In must come before Out",
  out: "Out must come after In",
};

export function useVideoEdits({ player, selection, updateProject, onFocusMotion }: EditsDeps) {
  const { projectRef, playheadRef, aimRef, flashOsd, seekTo, renderAt } = player;
  const { selectedIdRef, setSelectedId, setAimMode } = selection;
  const previewRef = useRef<{ base: VideoProject; shown: VideoProject } | null>(null);

  const previewBase = useCallback(() => {
    const cur = previewRef.current;
    return cur && projectRef.current === cur.shown ? cur.base : projectRef.current;
  }, [projectRef]);

  const previewProject = useCallback(
    (patch: Partial<VideoProject>) => {
      const base = previewBase();
      const shown = applyVideoPatch(base, patch);
      previewRef.current = { base, shown };
      projectRef.current = shown;
    },
    [previewBase, projectRef],
  );

  const endPreview = useCallback(() => {
    const cur = previewRef.current;
    previewRef.current = null;
    if (cur && projectRef.current === cur.shown) projectRef.current = cur.base;
  }, [projectRef]);

  const cancelPreview = useCallback(() => {
    if (!previewRef.current) return;
    endPreview();
    renderAt(playheadRef.current);
  }, [endPreview, playheadRef, renderAt]);

  const addZoomAtPlayhead = useCallback(() => {
    const p = projectRef.current;
    const zoom = zoomAtPlayhead(playheadRef.current, p.trim, `zoom-${Date.now()}`);
    if (!zoom) {
      flashOsd("Too close to the end");
      return;
    }
    updateProject({ zooms: insertZoom(p.zooms, zoom) });
    setSelectedId(zoom.id);
    onFocusMotion();
    setAimMode(true);
    flashOsd("Zoom added");
  }, [flashOsd, onFocusMotion, playheadRef, projectRef, setAimMode, setSelectedId, updateProject]);

  const cutAtPlayhead = useCallback(() => {
    const p = projectRef.current;
    const cuts = cutsWithPauseAt(p.trim, playheadRef.current);
    if (!cuts) {
      flashOsd("Too close to the end");
      return;
    }
    updateProject({ trim: { ...p.trim, cuts } });
    flashOsd("Cut inserted");
  }, [flashOsd, playheadRef, projectRef, updateProject]);

  const deleteSelectedZoom = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return false;
    updateProject({ zooms: projectRef.current.zooms.filter((z) => z.id !== id) });
    setSelectedId(null);
    setAimMode(false);
    flashOsd("Zoom removed");
    return true;
  }, [flashOsd, projectRef, selectedIdRef, setAimMode, setSelectedId, updateProject]);

  const setTrimPoint = useCallback(
    (side: "in" | "out") => {
      const trim = trimAtPlayhead(side, playheadRef.current, projectRef.current.trim);
      if (!trim) {
        flashOsd(TRIM_REJECT[side]);
        return;
      }
      updateProject({ trim });
      const at = side === "in" ? trim.start_ms : trim.end_ms;
      flashOsd(`${side === "in" ? "In" : "Out"} ${formatTimecode(at)}`);
    },
    [flashOsd, playheadRef, projectRef, updateProject],
  );

  const applyTrimEdge = useCallback(
    (side: "start" | "end", ms: number) => {
      const p = projectRef.current;
      const trim = trimEdgeAt(side, ms, p.trim, p.duration_ms);
      if (!trim) return;
      updateProject({ trim });
      seekTo(side === "start" ? trim.start_ms : trim.end_ms);
    },
    [projectRef, seekTo, updateProject],
  );

  const previewTrimEdge = useCallback(
    (side: "start" | "end", ms: number): VideoTrimRange => {
      const base = previewBase();
      const trim = trimEdgeAt(side, ms, base.trim, base.duration_ms) ?? base.trim;
      previewProject({ trim });
      seekTo(side === "start" ? trim.start_ms : trim.end_ms);
      return trim;
    },
    [previewBase, previewProject, seekTo],
  );

  const commitTrimEdge = useCallback(
    (side: "start" | "end", ms: number) => {
      endPreview();
      applyTrimEdge(side, ms);
    },
    [applyTrimEdge, endPreview],
  );

  const restoreCut = useCallback(
    (idx: number) => {
      const trim = projectRef.current.trim;
      updateProject({ trim: { ...trim, cuts: trim.cuts.filter((_, i) => i !== idx) } });
      flashOsd("Pause restored");
    },
    [flashOsd, projectRef, updateProject],
  );

  const selectZoom = useCallback(
    (z: ZoomKeyframe) => {
      setAimMode(false);
      if (z.id === selectedIdRef.current) {
        setSelectedId(null);
        return;
      }
      setSelectedId(z.id);
      onFocusMotion();
      seekTo(z.start_ms + Math.min(700, (z.end_ms - z.start_ms) / 2));
    },
    [onFocusMotion, seekTo, selectedIdRef, setAimMode, setSelectedId],
  );

  const updateSelectedZoom = useCallback(
    (patch: Partial<ZoomKeyframe>) => {
      const id = selectedIdRef.current;
      if (!id) return;
      updateProject({
        zooms: projectRef.current.zooms.map((z) => (z.id === id ? { ...z, ...patch } : z)),
      });
    },
    [projectRef, selectedIdRef, updateProject],
  );

  const updateZoom = useCallback(
    (id: string, patch: Partial<ZoomKeyframe>) => {
      updateProject({
        zooms: projectRef.current.zooms
          .map((z) => (z.id === id ? { ...z, ...patch } : z))
          .toSorted((a, b) => a.start_ms - b.start_ms),
      });
    },
    [projectRef, updateProject],
  );

  const aimSelectedZoom = useCallback(
    (target: { target_x: number; target_y: number }) =>
      updateSelectedZoom({ ...target, auto: false }),
    [updateSelectedZoom],
  );

  const updateWebcam = useCallback(
    (patch: Partial<WebcamConfig>) =>
      updateProject({ webcam: { ...(projectRef.current.webcam ?? DEFAULT_WEBCAM), ...patch } }),
    [projectRef, updateProject],
  );

  const previewWebcam = useCallback(
    (patch: Partial<WebcamConfig>) => {
      const base = previewBase();
      previewProject({ webcam: { ...(base.webcam ?? DEFAULT_WEBCAM), ...patch } });
      renderAt(playheadRef.current);
    },
    [playheadRef, previewBase, previewProject, renderAt],
  );

  const commitWebcam = useCallback(
    (patch: Partial<WebcamConfig>) => {
      endPreview();
      updateWebcam(patch);
    },
    [endPreview, updateWebcam],
  );

  const updateAudioMix = useCallback(
    (patch: Partial<AudioMixConfig>) =>
      updateProject({
        audio_mix: { ...(projectRef.current.audio_mix ?? DEFAULT_AUDIO_MIX), ...patch },
        preview_audio_path: null,
      }),
    [projectRef, updateProject],
  );

  const updateFrame = useCallback(
    (patch: Partial<FrameStyle>) =>
      updateProject({ frame: { ...projectRef.current.frame, ...patch } }),
    [projectRef, updateProject],
  );

  const escape = useCallback(() => {
    if (aimRef.current) setAimMode(false);
    else setSelectedId(null);
  }, [aimRef, setAimMode, setSelectedId]);

  return useMemo(
    () => ({
      updateProject,
      addZoomAtPlayhead,
      cutAtPlayhead,
      deleteSelectedZoom,
      setTrimPoint,
      applyTrimEdge,
      previewTrimEdge,
      commitTrimEdge,
      cancelPreview,
      restoreCut,
      selectZoom,
      updateSelectedZoom,
      updateZoom,
      aimSelectedZoom,
      updateWebcam,
      previewWebcam,
      commitWebcam,
      updateAudioMix,
      updateFrame,
      escape,
    }),
    [
      updateProject,
      addZoomAtPlayhead,
      cutAtPlayhead,
      deleteSelectedZoom,
      setTrimPoint,
      applyTrimEdge,
      previewTrimEdge,
      commitTrimEdge,
      cancelPreview,
      restoreCut,
      selectZoom,
      updateSelectedZoom,
      updateZoom,
      aimSelectedZoom,
      updateWebcam,
      previewWebcam,
      commitWebcam,
      updateAudioMix,
      updateFrame,
      escape,
    ],
  );
}

export type VideoEdits = ReturnType<typeof useVideoEdits>;
