import { useCallback, useRef, useState } from "react";
import {
  saveReplayBuffer,
  startRecording,
  startReplayBuffer,
  stopRecording,
  stopReplayBuffer,
  takeScreenshot,
  togglePauseRecording,
} from "../lib/bridge";
import { replayLabel } from "../components/dashboard/model";
import { errorText } from "../lib/dom";
import { normalizeProject } from "../lib/presets";
import type { ReaperProject } from "../lib/types";
import type { CaptureSettings } from "./useCaptureSettings";
import type { RecordingState } from "./useRecordingStatus";
import type { ShowToast } from "./useToast";

export type StopState = "idle" | "saving" | "failed";

interface CaptureDeps {
  settings: CaptureSettings;
  recording: RecordingState;
  onCaptured: (project: ReaperProject) => void;
  showToast: ShowToast;
}

export function useCaptureActions({ settings, recording, onCaptured, showToast }: CaptureDeps) {
  const { status, setStatus } = recording;
  const [busy, setBusy] = useState(false);
  /** Where a stop stands: saving the take, or failed and waiting for Retry stop. */
  const [stopState, setStopState] = useState<StopState>("idle");
  const busyRef = useRef(false);
  const audio = settings.micEnabled ? "both" : "system";

  const withBusy = useCallback(async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const captureScreenshot = () =>
    withBusy(async () => {
      try {
        const shot = await takeScreenshot(settings.source, undefined, settings.selectedWindow);
        onCaptured(normalizeProject<ReaperProject>({ ...shot, kind: "screenshot" }));
      } catch (err) {
        showToast(errorText(err, "Couldn’t take the screenshot. Try again."), { error: true });
      }
    });

  const resetStatus = () =>
    setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));

  const finishRecording = async () => {
    setStopState("saving");
    try {
      const vid = await stopRecording();
      setStopState("idle");
      resetStatus();
      onCaptured(normalizeProject<ReaperProject>({ ...vid, kind: "video" }));
    } catch (err) {
      setStopState("failed");
      recording.refresh();
      showToast(errorText(err, "Couldn’t stop the recording. Press Retry stop."), { error: true });
    }
  };

  const beginRecording = async () => {
    try {
      const st = await startRecording({
        source: settings.source,
        fps: 60,
        audio,
        preset: "sharp",
        window_address: settings.selectedWindow,
        track_cursor: true,
        auto_zoom: settings.autoZoom,
        webcam_enabled: settings.webcamEnabled,
      });
      setStatus(st);
      setStopState("idle");
    } catch (err) {
      showToast(errorText(err, "Couldn’t start the recording. Try again."), { error: true });
    }
  };

  const toggleRecord = () => withBusy(status.recording ? finishRecording : beginRecording);

  const togglePause = async () => {
    try {
      setStatus(await togglePauseRecording());
    } catch (err) {
      showToast(errorText(err, "Couldn’t pause the recording. Try again."), { error: true });
    }
  };

  const startReplay = (seconds: number) =>
    withBusy(async () => {
      try {
        setStatus(await startReplayBuffer({ seconds, fps: 60, audio, preset: "sharp" }));
        showToast(`Buffering the last ${replayLabel(seconds)}`);
      } catch (err) {
        showToast(errorText(err, "Couldn’t start the replay buffer. Try again."), { error: true });
      }
    });

  const saveReplay = async () => {
    try {
      const res = await saveReplayBuffer();
      showToast(`Clip saved to ${res.dir}`);
    } catch (err) {
      showToast(errorText(err, "Couldn’t save the clip. Try again."), { error: true });
    }
  };

  const stopReplay = async () => {
    try {
      setStatus(await stopReplayBuffer());
      showToast("Replay buffer stopped");
    } catch (err) {
      showToast(errorText(err, "Couldn’t stop the replay buffer. Try again."), { error: true });
    }
  };

  const primaryAction = () => {
    if (settings.mode === "screenshot" && !status.recording) void captureScreenshot();
    else void toggleRecord();
  };

  const quickScreenshot = () => {
    settings.setMode("screenshot");
    void captureScreenshot();
  };

  const quickRecord = () => {
    settings.setMode("video");
    void toggleRecord();
  };

  return {
    busy,
    stopState,
    primaryAction,
    quickScreenshot,
    quickRecord,
    togglePause: () => void togglePause(),
    startReplay: (seconds: number) => void startReplay(seconds),
    saveReplay: () => void saveReplay(),
    stopReplay: () => void stopReplay(),
  };
}

export type CaptureActions = ReturnType<typeof useCaptureActions>;
