import { useEffect, useState } from "react";
import { Dashboard } from "./components/Dashboard";
import { FloatingPill } from "./components/FloatingPill";
import { ScreenshotEditor } from "./editor/ScreenshotEditor";
import { VideoEditor } from "./editor/VideoEditor";
import {
  fetchCapabilities,
  fetchStatus,
  saveProjectRemote,
  startRecording,
  stopRecording,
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
  const [source, setSource] = useState<CaptureSource>("window");
  const [micEnabled, setMicEnabled] = useState(true);
  const [autoZoom, setAutoZoom] = useState(true);
  const [projects, setProjects] = useState<ReaperProject[]>(() => initialDemoProjects());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<CaptureCapabilities>({
    has_grim: true,
    has_slurp: true,
    has_gsr: true,
    has_ffmpeg: true,
    has_wl_copy: true,
    has_nvenc: true,
    has_av1: true,
    monitors: ["eDP-1", "DP-3"],
  });
  const [status, setStatus] = useState<RecordingStatus>({
    recording: false,
    paused: false,
    replay_active: false,
    elapsed_ms: 0,
    fps: 60,
    preset: "sharp",
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.accent = accent;
  }, [theme, accent]);

  useEffect(() => {
    fetchCapabilities().then(setCapabilities);
    fetchStatus().then(setStatus);
  }, []);

  useEffect(() => {
    if (!status.recording || status.paused) return;
    const t = window.setInterval(() => {
      setStatus((s) => (s.recording && !s.paused ? { ...s, elapsed_ms: s.elapsed_ms + 250 } : s));
    }, 250);
    return () => window.clearInterval(t);
  }, [status.recording, status.paused]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const handleUpdateProject = (next: ReaperProject) => {
    setProjects((prev) => prev.map((p) => (p.id === next.id ? next : p)));
    void saveProjectRemote(next);
  };

  const handleCaptureScreenshot = async () => {
    try {
      const shot = await takeScreenshot(source);
      const full: ReaperProject = { ...shot, kind: "screenshot" };
      setProjects((prev) => [full, ...prev]);
      setActiveId(full.id);
    } catch {
      const demo = {
        ...createDemoScreenshotProject(),
        id: `shot-${Date.now()}`,
        title: `Quick Snap · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      };
      setProjects((prev) => [demo, ...prev]);
      setActiveId(demo.id);
      showToast("Opened instant screenshot studio");
    }
  };

  const handleRecordToggle = async () => {
    if (status.recording) {
      try {
        const vid = await stopRecording();
        const full: ReaperProject = { ...vid, kind: "video" };
        setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));
        setProjects((prev) => [full, ...prev]);
        setActiveId(full.id);
      } catch {
        const demo = {
          ...createDemoVideoProject(),
          id: `vid-${Date.now()}`,
          title: `Launch Take · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
        };
        setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));
        setProjects((prev) => [demo, ...prev]);
        setActiveId(demo.id);
        showToast("Opened Auto-Zoom Launch Studio");
      }
      return;
    }

    try {
      const st = await startRecording({
        source,
        fps: 60,
        audio: micEnabled ? "both" : "system",
        preset: "sharp",
        track_cursor: true,
        auto_zoom: autoZoom,
      });
      setStatus(st);
    } catch {
      setStatus((s) => ({ ...s, recording: true, paused: false, elapsed_ms: 0, source }));
      showToast("Recording timer active (connect reaper-bridge for live NVENC)");
    }
  };

  const handleTogglePause = async () => {
    try {
      setStatus(await togglePauseRecording());
    } catch {
      setStatus((s) => ({ ...s, paused: !s.paused }));
    }
  };

  const handlePrimaryPillAction = () => {
    if (mode === "screenshot" && !status.recording) {
      void handleCaptureScreenshot();
    } else {
      void handleRecordToggle();
    }
  };

  if (isPillOnly) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-transparent p-3">
        <FloatingPill
          standalone
          mode={mode}
          source={source}
          micEnabled={micEnabled}
          autoZoom={autoZoom}
          status={status}
          onModeChange={setMode}
          onSourceChange={setSource}
          onToggleMic={() => setMicEnabled((m) => !m)}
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
          theme={theme}
          accent={accent}
          onThemeChange={setTheme}
          onAccentChange={setAccent}
          onOpenProject={setActiveId}
          onDeleteProject={(id) => setProjects((prev) => prev.filter((p) => p.id !== id))}
          onQuickScreenshot={() => void handleCaptureScreenshot()}
          onQuickRecord={() => {
            setMode("video");
            void handleRecordToggle();
          }}
        />
      )}

      {!activeProject && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center">
          <div className="pointer-events-auto">
            <FloatingPill
              mode={mode}
              source={source}
              micEnabled={micEnabled}
              autoZoom={autoZoom}
              status={status}
              onModeChange={setMode}
              onSourceChange={setSource}
              onToggleMic={() => setMicEnabled((m) => !m)}
              onToggleAutoZoom={() => setAutoZoom((z) => !z)}
              onPrimaryAction={handlePrimaryPillAction}
              onTogglePause={() => void handleTogglePause()}
            />
          </div>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed top-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-black/80 px-3.5 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
}
