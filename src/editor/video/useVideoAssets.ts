import { useCallback, useEffect, useState } from "react";
import { requestPreviewVideo } from "../../lib/bridge";
import type { VideoProject } from "../../lib/types";
import type { PreviewQuality } from "./previewSettings";
import { demoPeaks, type FilmSprite, loadFilmstrip, loadPeaks, videoSources } from "./media";

const previewRequested = new Set<string>();

export function useVideoSources(project: VideoProject, quality: PreviewQuality) {
  const [mixRev, setMixRev] = useState(0);
  const bumpMix = useCallback(() => setMixRev((r) => r + 1), []);
  const { id } = project;
  const needsPreview = !project.demo_mode && Boolean(project.webcam_path) && !project.preview_video;
  useEffect(() => {
    if (!needsPreview || previewRequested.has(id)) return;
    previewRequested.add(id);
    void requestPreviewVideo(id).catch(() => previewRequested.delete(id));
  }, [id, needsPreview]);
  return { ...videoSources(project, mixRev, quality), bumpMix };
}

export function useVideoAssets(project: VideoProject, videoSrc: string | null) {
  const { id, width, height, duration_ms: durationMs } = project;
  const demo = Boolean(project.demo_mode);
  const [peaks, setPeaks] = useState<number[] | null>(() => (demo ? demoPeaks(durationMs) : null));
  const [filmstrip, setFilmstrip] = useState<FilmSprite | null>(null);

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
    const shape = { id, width, height, duration_ms: durationMs, demo_mode: demo };
    const urls: string[] = [];
    void loadFilmstrip(shape, ac.signal).then((out) => {
      if (!out || ac.signal.aborted) return;
      if (!out.blob) {
        if (out.dataUrl) setFilmstrip({ ...out, url: out.dataUrl });
        return;
      }
      const url = URL.createObjectURL(out.blob);
      urls.push(url);
      setFilmstrip({ ...out, url });
    });
    return () => {
      ac.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [id, demo, durationMs, width, height]);

  return { peaks, filmstrip };
}
