import { type RefObject, useCallback, useMemo, useState } from "react";
import { analyzeVideoRemote, renderAudioMixRemote } from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { DEMO_SILENCES } from "../../lib/presets";
import { DEFAULT_AUDIO_MIX, type VideoProject } from "../../lib/types";
import type { EditorNote } from "./ExportControls";
import { uniqueCuts } from "./projectEdits";

interface TaskDeps {
  projectRef: RefObject<VideoProject>;
  updateProject: (patch: Partial<VideoProject>) => void;
  showNote: (note: EditorNote) => void;
  bumpMix: () => void;
}

const isRecorded = (p: VideoProject) => !p.demo_mode && Boolean(p.video_path);

export function useVideoTasks({ projectRef, updateProject, showNote, bumpMix }: TaskDeps) {
  const [analyzing, setAnalyzing] = useState(false);
  const [mixing, setMixing] = useState(false);

  const detectSilences = useCallback(async () => {
    const p = projectRef.current;
    if (!isRecorded(p)) {
      const cuts = DEMO_SILENCES.map(([a, b]): [number, number] => [a, b]);
      updateProject({ trim: { ...p.trim, cuts } });
      return;
    }
    setAnalyzing(true);
    try {
      const rep = await analyzeVideoRemote(p.id, false);
      const cur = projectRef.current;
      const cuts = uniqueCuts(rep.cuts.map((c): [number, number] => [c.start_ms, c.end_ms]));
      updateProject({
        trim: { ...cur.trim, cuts },
        chapters: cur.chapters?.length ? cur.chapters : rep.chapters,
      });
      if (cuts.length === 0) showNote({ text: "No pauses long enough to cut" });
    } catch (err) {
      showNote({ text: errorText(err, "Couldn’t analyze the audio"), error: true });
    } finally {
      setAnalyzing(false);
    }
  }, [projectRef, showNote, updateProject]);

  const masterMix = useCallback(async () => {
    const p = projectRef.current;
    if (!isRecorded(p)) {
      showNote({ text: "Studio Audio Mix applies to recorded clips." });
      return;
    }
    setMixing(true);
    try {
      const res = await renderAudioMixRemote(p.id, p.audio_mix ?? DEFAULT_AUDIO_MIX);
      updateProject({
        preview_audio_path: res.preview_audio_path,
        ...(typeof res.revision === "number" ? { revision: res.revision } : {}),
      });
      bumpMix();
      const lufs = typeof res.lufs === "number" ? ` · ${res.lufs.toFixed(1)} LUFS` : "";
      showNote({ text: `Studio audio mix ready${lufs}` });
    } catch (err) {
      showNote({ text: errorText(err, "Audio mix failed"), error: true });
    } finally {
      setMixing(false);
    }
  }, [bumpMix, projectRef, showNote, updateProject]);

  return useMemo(
    () => ({ analyzing, mixing, detectSilences, masterMix }),
    [analyzing, mixing, detectSilences, masterMix],
  );
}

export type VideoTasks = ReturnType<typeof useVideoTasks>;
