import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { mediaUrl, uploadVoiceOver } from "../../lib/bridge";
import type { VoiceOverClip } from "../../lib/types";
import type { VideoEdits } from "./useVideoEdits";
import type { VideoPlayer } from "./useVideoPlayer";
import {
  COUNT_IN,
  levelFromSamples,
  MIN_TAKE_MS,
  removeTake,
  withTake,
  voiceOverCursor,
} from "./voiceover";

export type VoiceOverPhase =
  | { kind: "idle" }
  | { kind: "count"; n: number }
  | { kind: "recording"; startMs: number }
  | { kind: "saving" };

interface Session {
  stream: MediaStream;
  recorder: MediaRecorder;
  ctx: AudioContext;
  analyser: AnalyserNode;
  startMs: number;
  startedAt: number;
  raf: number;
  timer: number;
}

const MIME = "audio/webm;codecs=opus";

function stopTracks(s: Pick<Session, "stream" | "ctx">) {
  for (const t of s.stream.getTracks()) t.stop();
  void s.ctx.close();
}

export function useVoiceOver({
  player,
  edits,
  deviceId,
}: {
  player: VideoPlayer;
  edits: VideoEdits;
  deviceId: string | null;
}) {
  const [phase, setPhase] = useState<VoiceOverPhase>({ kind: "idle" });
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const session = useRef<Session | null>(null);
  const phaseRef = useRef<VoiceOverPhase>({ kind: "idle" });
  const moveTo = useCallback((next: VoiceOverPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);
  const phaseKind = useCallback((): VoiceOverPhase["kind"] => phaseRef.current.kind, []);
  const projectRef = player.projectRef;
  const silenceVideo = player.setVoiceMute;

  const finish = useCallback(
    async (keep: boolean) => {
      const s = session.current;
      if (!s) return;
      session.current = null;
      cancelAnimationFrame(s.raf);
      window.clearInterval(s.timer);
      const takeMs = performance.now() - s.startedAt;
      const recorded = new Promise<Blob>((resolve) => {
        s.recorder.addEventListener("dataavailable", (e) => resolve(e.data), { once: true });
      });
      if (s.recorder.state !== "inactive") s.recorder.stop();
      const take = await recorded;
      stopTracks(s);
      if (player.playingRef.current) player.togglePlay();
      silenceVideo(false);
      setLevel(0);
      if (!keep || takeMs < MIN_TAKE_MS) {
        moveTo({ kind: "idle" });
        return;
      }
      moveTo({ kind: "saving" });
      try {
        const path = await uploadVoiceOver(projectRef.current.id, take);
        const mix = projectRef.current.audio_mix;
        const next = withTake(mix?.voiceovers, {
          id: `vo-${Date.now().toString(36)}`,
          path,
          start_ms: s.startMs,
          duration_ms: Math.round(takeMs * Math.max(0.25, projectRef.current.trim.speed)),
        });
        edits.updateAudioMix({ voiceovers: next.clips });
        if (next.replaced > 0) {
          toast(
            next.replaced === 1
              ? "Replaced the earlier take here"
              : `Replaced ${next.replaced} earlier takes here`,
          );
        }
      } catch (err) {
        toast.error("Couldn't save the voice-over", {
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        moveTo({ kind: "idle" });
      }
    },
    [edits, moveTo, player, projectRef, silenceVideo],
  );

  const begin = useCallback(async () => {
    if (phaseKind() !== "idle") return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
          ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
        },
      });
    } catch {
      toast.error("Reaper can't hear your microphone", {
        description: "Allow microphone access, then try again.",
      });
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const meter = () => {
      analyser.getFloatTimeDomainData(buf);
      setLevel(levelFromSamples(buf));
      if (session.current) session.current.raf = requestAnimationFrame(meter);
    };

    for (let n = COUNT_IN; n > 0; n -= 1) {
      moveTo({ kind: "count", n });
      await new Promise((r) => window.setTimeout(r, 700));
      if (phaseKind() !== "count") {
        stopTracks({ stream, ctx });
        return;
      }
    }

    const recorder = new MediaRecorder(stream, { mimeType: MIME });
    const startMs = player.playheadRef.current;
    const startedAt = performance.now();
    session.current = {
      stream,
      recorder,
      ctx,
      analyser,
      startMs,
      startedAt,
      raf: requestAnimationFrame(meter),
      timer: window.setInterval(() => setElapsed(performance.now() - startedAt), 100),
    };
    const lost = () => {
      if (session.current?.recorder !== recorder) return;
      toast("Your microphone went away", { description: "Reaper kept the take up to that point." });
      void finish(true);
    };
    stream.getAudioTracks()[0]?.addEventListener("ended", lost, { once: true });
    recorder.addEventListener("error", lost, { once: true });
    recorder.start();
    silenceVideo(true);
    if (!player.playingRef.current) player.togglePlay();
    setElapsed(0);
    moveTo({ kind: "recording", startMs });
  }, [deviceId, finish, moveTo, phaseKind, player, silenceVideo]);

  const toggle = useCallback(() => {
    const k = phaseRef.current.kind;
    if (k === "idle") void begin();
    else if (k === "count") moveTo({ kind: "idle" });
    else if (k === "recording") void finish(true);
  }, [begin, finish, moveTo]);

  const cancel = useCallback(() => {
    const k = phaseRef.current.kind;
    if (k === "count") moveTo({ kind: "idle" });
    else if (k === "recording") void finish(false);
  }, [finish, moveTo]);

  useEffect(() => {
    if (phase.kind !== "recording") return;
    const { trim } = projectRef.current;
    const id = window.setInterval(() => {
      if (player.playheadRef.current >= trim.end_ms - 30) void finish(true);
    }, 120);
    return () => window.clearInterval(id);
  }, [phase.kind, player.playheadRef, projectRef, finish]);

  useEffect(() => {
    if (phase.kind === "idle" || phase.kind === "saving") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [phase.kind, cancel]);

  useEffect(
    () => () => {
      const s = session.current;
      if (!s) return;
      session.current = null;
      cancelAnimationFrame(s.raf);
      window.clearInterval(s.timer);
      if (s.recorder.state !== "inactive") s.recorder.stop();
      stopTracks(s);
    },
    [],
  );

  const remove = useCallback(
    (id: string) =>
      edits.updateAudioMix({
        voiceovers: removeTake(projectRef.current.audio_mix?.voiceovers, id),
      }),
    [edits, projectRef],
  );

  return { phase, level, elapsed, toggle, cancel, remove };
}

export type VoiceOver = ReturnType<typeof useVoiceOver>;

export function useVoiceOverPlayback(clips: VoiceOverClip[], player: VideoPlayer, active: boolean) {
  const els = useRef(new Map<string, HTMLAudioElement>());

  useEffect(() => {
    const map = els.current;
    const keep = new Set(clips.map((c) => c.id));
    for (const [id, el] of map) {
      if (!keep.has(id)) {
        el.pause();
        el.removeAttribute("src");
        map.delete(id);
      }
    }
    for (const c of clips) {
      if (map.has(c.id)) continue;
      const src = mediaUrl(c.path);
      if (!src) continue;
      const el = new Audio(src);
      el.preload = "auto";
      map.set(c.id, el);
    }
  }, [clips]);

  useEffect(() => {
    const map = els.current;
    if (!active || !player.playing || clips.length === 0) {
      for (const el of map.values()) el.pause();
      return;
    }
    let raf = 0;
    const tick = () => {
      const ms = player.playheadRef.current;
      for (const c of clips) {
        const el = map.get(c.id);
        if (!el) continue;
        const at = voiceOverCursor(c, ms);
        if (at === null || c.gain <= 0) {
          if (!el.paused) el.pause();
          continue;
        }
        if (Math.abs(el.currentTime - at) > 0.15) el.currentTime = at;
        el.volume = Math.min(1, c.gain);
        if (el.paused) void el.play().catch(() => undefined);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      for (const el of map.values()) el.pause();
    };
  }, [active, clips, player.playing, player.playheadRef]);

  useEffect(
    () => () => {
      for (const el of els.current.values()) {
        el.pause();
        el.removeAttribute("src");
      }
      els.current.clear();
    },
    [],
  );
}
