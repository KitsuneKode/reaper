import { useEffect, useRef, useState } from "react";
import { Dashboard } from "./components/Dashboard";
import { FloatingPill } from "./components/FloatingPill";
import { ScreenshotEditor } from "./editor/ScreenshotEditor";
import { VideoEditor } from "./editor/VideoEditor";
import {
  deleteProjectRemote,
  fetchCapabilities,
  fetchStatus,
  fetchWindows,
  listProjectsRemote,
  saveProjectRemote,
  saveReplayBuffer,
  saveWebcamRecording,
  startRecording,
  startReplayBuffer,
  stopRecording,
  stopReplayBuffer,
  takeScreenshot,
  togglePauseRecording,
} from "./lib/bridge";
import {
  createDemoScreenshotProject,
  createDemoVideoProject,
  initialDemoProjects,
} from "./lib/presets";
import type {
  AccentId,
  CaptureCapabilities,
  CaptureMode,
  CaptureSource,
  HyprWindow,
  ReaperProject,
  RecordingStatus,
  ThemeMode,
} from "./lib/types";

export function App() {
  const isPillOnly =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "pill";

  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [accent, setAccent] = useState<AccentId>("cobalt");
  const [mode, setMode] = useState<CaptureMode>("video");
  const [source, setSource] = useState<CaptureSource>("screen");
  const [selectedWindow, setSelectedWindow] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [webcamEnabled, setWebcamEnabled] = useState(false);
  const [autoZoom, setAutoZoom] = useState(true);
  const [projects, setProjects] = useState<ReaperProject[]>(() => initialDemoProjects());
  const [windows, setWindows] = useState<HyprWindow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [capabilities, setCapabilities] = useState<CaptureCapabilities>({
    has_grim: false,
    has_slurp: false,
    has_gsr: false,
    has_ffmpeg: false,
    has_wl_copy: false,
    has_nvenc: false,
    has_av1: false,
    monitors: [],
    bridge_connected: false,
  });
  const [status, setStatus] = useState<RecordingStatus>({
    recording: false,
    paused: false,
    replay_active: false,
    elapsed_ms: 0,
    fps: 60,
    preset: "sharp",
  });

  const webcamRecorderRef = useRef<MediaRecorder | null>(null);
  const webcamChunksRef = useRef<Blob[]>([]);
  const webcamStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.accent = accent;
  }, [theme, accent]);

  useEffect(() => {
    void fetchCapabilities().then(setCapabilities);
    void fetchStatus().then(setStatus);
    void fetchWindows().then(setWindows);
    void listProjectsRemote()
      .then((diskProjects) => {
        if (diskProjects.length > 0) {
          setProjects([...diskProjects, ...initialDemoProjects()]);
        }
      })
      .catch(() => {
        // Offline mode: keep interactive sample projects available.
      });
  }, []);

  useEffect(() => {
    if (!status.recording) return;
    const t = window.setInterval(() => {
      void fetchStatus().then((st) => {
        setStatus(st);
      });
    }, 500);
    return () => window.clearInterval(t);
  }, [status.recording]);

  const showToast = (text: string, error = false) => {
    setToast({ text, error });
    window.setTimeout(() => setToast(null), 3200);
  };

  const handleUpdateProject = (next: ReaperProject) => {
    setProjects((prev) => prev.map((p) => (p.id === next.id ? next : p)));
    const isDemo = next.kind === "video" ? Boolean(next.demo_mode) : !next.image_path;
    if (!isDemo) {
      void saveProjectRemote(next).catch(() => {});
    }
  };

  const handleDeleteProject = (id: string) => {
    const target = projects.find((p) => p.id === id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    const isDemo = target && (target.kind === "video" ? Boolean(target.demo_mode) : !target.image_path);
    if (!isDemo) {
      void deleteProjectRemote(id).catch((err) => {
        showToast(err instanceof Error ? err.message : "Failed to delete project", true);
      });
    }
  };

  const startWebcamCapture = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 640 }, facingMode: "user" },
        audio: false,
      });
      webcamStreamRef.current = stream;
      webcamChunksRef.current = [];
      const mr = new MediaRecorder(stream, { mimeType: "video/webm" });
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) webcamChunksRef.current.push(ev.data);
      };
      mr.start(250);
      webcamRecorderRef.current = mr;
    } catch {
      webcamRecorderRef.current = null;
    }
  };

  const stopWebcamCapture = async (): Promise<string | null> => {
    const mr = webcamRecorderRef.current;
    const stream = webcamStreamRef.current;
    webcamRecorderRef.current = null;
    webcamStreamRef.current = null;
    if (!mr) {
      stream?.getTracks().forEach((t) => t.stop());
      return null;
    }
    return new Promise((resolve) => {
      mr.onstop = () => {
        stream?.getTracks().forEach((t) => t.stop());
        const blob = new Blob(webcamChunksRef.current, { type: "video/webm" });
        webcamChunksRef.current = [];
        if (blob.size < 64) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      };
      if (mr.state !== "inactive") mr.stop();
      else resolve(null);
    });
  };

  const handleCaptureScreenshot = async () => {
    try {
      const shot = await takeScreenshot(source, undefined, selectedWindow);
      const full: ReaperProject = { ...shot, kind: "screenshot" };
      setProjects((prev) => [full, ...prev]);
      setActiveId(full.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Screenshot failed", true);
    }
  };

  const handleRecordToggle = async () => {
    if (status.recording) {
      try {
        const [vid, webcamDataUrl] = await Promise.all([stopRecording(), stopWebcamCapture()]);
        let finalVid = vid;
        if (webcamDataUrl) {
          try {
            const saved = await saveWebcamRecording(vid.id, webcamDataUrl);
            finalVid = {
              ...vid,
              webcam_path: saved.webcam_path,
              webcam: { ...(vid.webcam ?? { enabled: true, shape: "circle", x: 0.86, y: 0.79, size: 0.21, mirror: true, auto_shrink_on_zoom: true, border: true }), enabled: true },
            };
            await saveProjectRemote({ ...finalVid, kind: "video" });
          } catch {
            // Keep screen recording even if webcam upload fails
          }
        }
        const full: ReaperProject = { ...finalVid, kind: "video" };
        setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));
        setProjects((prev) => [full, ...prev]);
        setActiveId(full.id);
      } catch (err) {
        setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));
        showToast(err instanceof Error ? err.message : "Stop recording failed", true);
      }
      return;
    }

    try {
      const st = await startRecording({
        source,
        fps: 60,
        audio: micEnabled ? "both" : "system",
        preset: "sharp",
        window_address: selectedWindow,
        track_cursor: true,
        auto_zoom: autoZoom,
        webcam_enabled: webcamEnabled,
      });
      setStatus(st);
      if (webcamEnabled) {
        void startWebcamCapture();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not start recording", true);
    }
  };

  const handleTogglePause = async () => {
    try {
      setStatus(await togglePauseRecording());
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Pause failed", true);
    }
  };

  const handleStartReplay = async (seconds: number) => {
    try {
      const st = await startReplayBuffer({
        seconds,
        fps: 60,
        audio: micEnabled ? "both" : "system",
        preset: "sharp",
      });
      setStatus(st);
      showToast(`RAM replay buffer active (${seconds}s)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Replay failed", true);
    }
  };

  const handleSaveReplay = async () => {
    try {
      const res = await saveReplayBuffer();
      showToast(`Saved replay clip to ${res.dir}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Save replay failed", true);
    }
  };

  const handleStopReplay = async () => {
    try {
      setStatus(await stopReplayBuffer());
      showToast("Replay buffer stopped");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Stop replay failed", true);
    }
  };

  const handlePrimaryPillAction = () => {
    if (mode === "screenshot" && !status.recording) {
      void handleCaptureScreenshot();
    } else {
      void handleRecordToggle();
    }
  };

  const openSampleVideo = () => {
    const existing = projects.find((p) => p.id === "demo-launch-take");
    if (existing) {
      setActiveId(existing.id);
      return;
    }
    const demo = createDemoVideoProject();
    setProjects((prev) => [demo, ...prev]);
    setActiveId(demo.id);
  };

  const openSampleScreenshot = () => {
    const existing = projects.find((p) => p.id === "demo-shot-release");
    if (existing) {
      setActiveId(existing.id);
      return;
    }
    const demo = createDemoScreenshotProject();
    setProjects((prev) => [demo, ...prev]);
    setActiveId(demo.id);
  };

  if (isPillOnly) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-transparent p-3">
        <FloatingPill
          standalone
          mode={mode}
          source={source}
          micEnabled={micEnabled}
          webcamEnabled={webcamEnabled}
          autoZoom={autoZoom}
          status={status}
          onModeChange={setMode}
          onSourceChange={setSource}
          onToggleMic={() => setMicEnabled((m) => !m)}
          onToggleWebcam={() => setWebcamEnabled((w) => !w)}
          onToggleAutoZoom={() => setAutoZoom((z) => !z)}
          onPrimaryAction={handlePrimaryPillAction}
          onTogglePause={() => void handleTogglePause()}
        />
      </div>
    );
  }

  const activeProject = projects.find((p) => p.id === activeId) ?? null;

  return (
    <div className="relative flex h-full w-full flex-col p-3 overflow-hidden">
      {activeProject?.kind === "screenshot" ? (
        <ScreenshotEditor
          project={activeProject}
          onChange={handleUpdateProject}
          onBack={() => setActiveId(null)}
        />
      ) : activeProject?.kind === "video" ? (
        <VideoEditor
          project={activeProject}
          onChange={handleUpdateProject}
          onBack={() => setActiveId(null)}
        />
      ) : (
        <Dashboard
          projects={projects}
          capabilities={capabilities}
          status={status}
          windows={windows}
          source={source}
          selectedWindow={selectedWindow}
          theme={theme}
          accent={accent}
          onThemeChange={setTheme}
          onAccentChange={setAccent}
          onSelectWindow={setSelectedWindow}
          onOpenProject={setActiveId}
          onDeleteProject={handleDeleteProject}
          onQuickScreenshot={() => void handleCaptureScreenshot()}
          onQuickRecord={() => {
            setMode("video");
            void handleRecordToggle();
          }}
          onStartReplay={(s) => void handleStartReplay(s)}
          onSaveReplay={() => void handleSaveReplay()}
          onStopReplay={() => void handleStopReplay()}
          onOpenSampleVideo={openSampleVideo}
          onOpenSampleScreenshot={openSampleScreenshot}
        />
      )}

      {!activeProject && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center">
          <div className="pointer-events-auto">
            <FloatingPill
              mode={mode}
              source={source}
              micEnabled={micEnabled}
              webcamEnabled={webcamEnabled}
              autoZoom={autoZoom}
              status={status}
              onModeChange={setMode}
              onSourceChange={(s) => {
                setSource(s);
                if (s === "window") void fetchWindows().then(setWindows);
              }}
              onToggleMic={() => setMicEnabled((m) => !m)}
              onToggleWebcam={() => setWebcamEnabled((w) => !w)}
              onToggleAutoZoom={() => setAutoZoom((z) => !z)}
              onPrimaryAction={handlePrimaryPillAction}
              onTogglePause={() => void handleTogglePause()}
            />
          </div>
        </div>
      )}

      {toast && (
        <div
          className="pointer-events-none fixed top-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-3.5 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md"
          style={{ background: toast.error ? "rgba(225,29,72,0.9)" : "rgba(15,23,42,0.88)" }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
