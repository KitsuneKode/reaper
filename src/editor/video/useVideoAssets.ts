import { useCallback, useEffect, useState } from "react";
import { requestPreviewVideo } from "../../lib/bridge";
import type { VideoProject } from "../../lib/types";
import { demoPeaks, loadFilmstrip, loadPeaks, videoSources } from "./media";

const previewRequested = new Set<string>();

export function useVideoSources(project: VideoProject) {
  const [mixRev, setMixRev] = useState(0);
  const bumpMix = useCallback(() => setMixRev((r) => r + 1), []);
  const { id } = project;
  const needsPreview = !project.demo_mode && Boolean(project.webcam_path) && !project.preview_video;
  useEffect(() => {
    if (!needsPreview || previewRequested.has(id)) return;
    previewRequested.add(id);
    void requestPreviewVideo(id).catch(() => previewRequested.delete(id));
  }, [id, needsPreview]);
  return { ...videoSources(project, mixRev), bumpMix };
}

export function useVideoAssets(project: VideoProject, videoSrc: string | null) {
  const { id, width, height, duration_ms: durationMs } = project;
  const demo = Boolean(project.demo_mode);
  const [peaks, setPeaks] = useState<number[] | null>(() => (demo ? demoPeaks(durationMs) : null));
  const [frames, setFrames] = useState<string[]>([]);

  useEffect(() => {
    if (demo || !videoSrc) return;
    const ac = new AbortController();
    void loadPeaks(id, videoSrc, durationMs, ac.signal).then((p) => {
      if (!ac.signal.aborted && p) setPeaks(p);
    });
    return () => ac.abort();
  }, [id, videoSrc, demo, durationMs]);

  useEffect(() => {
    const ac = new AbortController();
    const shape = { width, height, duration_ms: durationMs, demo_mode: demo };
    void loadFilmstrip(shape, videoSrc, ac.signal).then((out) => {
      if (!ac.signal.aborted && out.length > 0) setFrames(out);
    });
    return () => ac.abort();
  }, [videoSrc, demo, durationMs, width, height]);

  return { peaks, frames };
}
