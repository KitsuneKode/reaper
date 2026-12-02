import { useCallback, useRef, useState } from "react";
import {
  saveProjectRemote,
  saveReplayBuffer,
  saveWebcamRecording,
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
import { DEFAULT_WEBCAM, type ReaperProject, type VideoProject } from "../lib/types";
import type { CaptureSettings } from "./useCaptureSettings";
import type { RecordingState } from "./useRecordingStatus";
import type { ShowToast } from "./useToast";
import { useWebcamRecorder } from "./useWebcamRecorder";

interface CaptureDeps {
  settings: CaptureSettings;
  recording: RecordingState;
  onCaptured: (project: ReaperProject) => void;
  showToast: ShowToast;
}

async function attachWebcam(vid: VideoProject, dataUrl: string): Promise<VideoProject> {
  const saved = await saveWebcamRecording(vid.id, dataUrl);
  const withCam: VideoProject = {
    ...vid,
    webcam_path: saved.webcam_path,
    webcam: { ...(vid.webcam ?? DEFAULT_WEBCAM), enabled: true },
  };
  const stored = await saveProjectRemote({ ...withCam, kind: "video" });
  return typeof stored.revision === "number" ? { ...withCam, revision: stored.revision } : withCam;
}

export function useCaptureActions({ settings, recording, onCaptured, showToast }: CaptureDeps) {
  const { status, setStatus } = recording;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const onCameraUnavailable = useCallback(
    () => showToast("Camera unavailable — recording the screen only", { error: true }),
    [showToast],
  );
  const webcam = useWebcamRecorder(onCameraUnavailable);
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
        showToast(errorText(err, "Screenshot failed"), { error: true });
      }
    });

  const resetStatus = () =>
    setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));

  const finishRecording = async () => {
    try {
      const [vid, webcamDataUrl] = await Promise.all([stopRecording(), webcam.stop()]);
      let finalVid = vid;
      if (webcamDataUrl) {
        finalVid = await attachWebcam(vid, webcamDataUrl).catch(() => {
          showToast("Saved the recording without the camera", { error: true });
          return vid;
        });
      }
      resetStatus();
      onCaptured(normalizeProject<ReaperProject>({ ...finalVid, kind: "video" }));
    } catch (err) {
      recording.refresh();
      showToast(errorText(err, "Couldn’t stop the recording"), { error: true });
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
      if (settings.webcamEnabled) void webcam.start();
    } catch (err) {
      showToast(errorText(err, "Couldn’t start recording"), { error: true });
    }
  };

  const toggleRecord = () => withBusy(status.recording ? finishRecording : beginRecording);

  const togglePause = async () => {
    try {
      setStatus(await togglePauseRecording());
    } catch (err) {
      showToast(errorText(err, "Couldn’t pause"), { error: true });
    }
  };

  const startReplay = (seconds: number) =>
    withBusy(async () => {
      try {
        setStatus(await startReplayBuffer({ seconds, fps: 60, audio, preset: "sharp" }));
        showToast(`Buffering the last ${replayLabel(seconds)}`);
      } catch (err) {
        showToast(errorText(err, "Couldn’t start the replay buffer"), { error: true });
      }
    });

  const saveReplay = async () => {
    try {
      const res = await saveReplayBuffer();
      showToast(`Clip saved to ${res.dir}`);
    } catch (err) {
      showToast(errorText(err, "Couldn’t save the clip"), { error: true });
    }
  };

  const stopReplay = async () => {
    try {
      setStatus(await stopReplayBuffer());
      showToast("Replay buffer stopped");
    } catch (err) {
      showToast(errorText(err, "Couldn’t stop the replay buffer"), { error: true });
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
