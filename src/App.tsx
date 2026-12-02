import { AlertCircle, Check } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dashboard } from "./components/Dashboard";
import { FloatingPill } from "./components/FloatingPill";
import {
  BridgeHttpError,
  deleteProjectRemote,
  exportVideoRemote,
  fetchCapabilities,
  fetchProjectTelemetry,
  fetchStatus,
  fetchStudioSync,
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
import { createStudioSync, mergeCatalog } from "./lib/catalogSync";
import {
  createDemoScreenshotProject,
  createDemoVideoProject,
  DEFAULT_ACCENT,
  DEMO_SHOT_ID,
  DEMO_VIDEO_ID,
  initialDemoProjects,
  isAccentId,
  isSampleProject,
  normalizeProject,
} from "./lib/presets";
import { createSaveQueue } from "./lib/saveQueue";
import {
  type AccentId,
  type CaptureCapabilities,
  type CaptureMode,
  type CaptureSource,
  DEFAULT_WEBCAM,
  type HyprWindow,
  type ReaperProject,
  type RecordingStatus,
  type ThemeMode,
} from "./lib/types";

const ScreenshotEditor = lazy(() =>
  import("./editor/ScreenshotEditor").then((mod) => ({ default: mod.ScreenshotEditor })),
);
const VideoEditor = lazy(() =>
  import("./editor/VideoEditor").then((mod) => ({ default: mod.VideoEditor })),
);

interface ToastState {
  id: number;
  text: string;
  error?: boolean;
  action?: { label: string; run: () => void };
}

interface PendingDelete {
  project: ReaperProject;
  index: number;
  timer: number;
}

function readPref<T>(key: string, valid: (v: unknown) => v is T, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (valid(raw)) return raw;
  } catch {
    return fallback;
  }
  return fallback;
}

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

const isTheme = (v: unknown): v is ThemeMode => v === "dark" || v === "light";
const errText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

const SAVE_DEBOUNCE_MS = 400;
const UNDO_MS = 5000;

export function App() {
  const isPillOnly =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "pill";

  const [theme, setTheme] = useState<ThemeMode>(() => readPref("reaper:theme", isTheme, "dark"));
  const [accent, setAccent] = useState<AccentId>(() =>
    readPref("reaper:accent", isAccentId, DEFAULT_ACCENT),
  );
  const [mode, setMode] = useState<CaptureMode>("video");
  const [source, setSource] = useState<CaptureSource>("screen");
  const [selectedWindow, setSelectedWindow] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [webcamEnabled, setWebcamEnabled] = useState(false);
  const [autoZoom, setAutoZoom] = useState(true);
  const [projects, setProjects] = useState<ReaperProject[]>(() => initialDemoProjects());
  const [initialProject] = useState(() =>
    new URLSearchParams(window.location.search).get("project"),
  );
  const urlReadyRef = useRef(!initialProject);
  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);
  const [windows, setWindows] = useState<HyprWindow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [busy, setBusy] = useState(false);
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
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);
  const busyRef = useRef(false);
  const telemetryLoadedRef = useRef(new Set<string>());
  const pendingDeleteRef = useRef<PendingDelete | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.accent = accent;
    document.documentElement.classList.toggle("dark", theme === "dark");
    writePref("reaper:theme", theme);
    writePref("reaper:accent", accent);
  }, [theme, accent]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
    setToast(null);
  }, []);

  const showToast = useCallback(
    (text: string, opts: { error?: boolean; action?: ToastState["action"]; ms?: number } = {}) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastSeqRef.current += 1;
      setToast({ id: toastSeqRef.current, text, error: opts.error, action: opts.action });
      toastTimerRef.current = window.setTimeout(
        () => {
          toastTimerRef.current = null;
          setToast(null);
        },
        opts.ms ?? (opts.error ? 5000 : 3200),
      );
    },
    [],
  );

  const queue = useMemo(
    () =>
      createSaveQueue<ReaperProject>({
        debounceMs: SAVE_DEBOUNCE_MS,
        save: (p, opts) => saveProjectRemote(p, opts),
        onSaved: (id, revision) => {
          if (typeof revision !== "number") return;
          setProjects((prev) =>
            prev.map((item) => (item.id === id ? { ...item, revision } : item)),
          );
        },
      }),
    [],
  );

  const refreshCatalog = useCallback(
    async (openProjectId: string | null) => {
      const disk = (await listProjectsRemote()).map(normalizeProject);
      for (const p of disk) {
        if (typeof p.revision === "number" && !queue.isDirty(p.id))
          queue.setRevision(p.id, p.revision);
      }
      const hidden = new Set(pendingDeleteRef.current ? [pendingDeleteRef.current.project.id] : []);
      setProjects((prev) =>
        mergeCatalog(prev, disk, {
          isDirty: queue.isDirty,
          isSample: isSampleProject,
          hiddenIds: hidden,
        }),
      );
      if (openProjectId && disk.some((p) => p.id === openProjectId)) setActiveId(openProjectId);
    },
    [queue],
  );

  useEffect(() => {
    if (isPillOnly) return;
    let syncFailing = false;
    const studioSync = createStudioSync({
      fetchSync: fetchStudioSync,
      refresh: async (open) => {
        await refreshCatalog(open);
        void fetchStatus().then(setStatus);
      },
      onError: (err) => {
        if (syncFailing) return;
        syncFailing = true;
        showToast(errText(err, "Couldn’t refresh your library"), { error: true });
      },
      onRecovered: () => {
        syncFailing = false;
      },
    });
    void fetchCapabilities().then(setCapabilities);
    void fetchStatus().then(setStatus);
    void fetchWindows().then(setWindows);
    void studioSync.start(initialProject).finally(() => {
      urlReadyRef.current = true;
      if (initialProject && projectsRef.current.some((p) => p.id === initialProject)) {
        setActiveId((cur) => cur ?? initialProject);
      }
    });
    const poll = () => {
      if (document.visibilityState === "hidden") return;
      void studioSync.poll();
    };
    const timer = window.setInterval(poll, 1200);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [isPillOnly, initialProject, refreshCatalog, showToast]);

  useEffect(() => {
    if (!isPillOnly) return;
    void fetchStatus().then(setStatus);
  }, [isPillOnly]);

  useEffect(() => {
    if (isPillOnly || (!activeId && !urlReadyRef.current)) return;
    const url = new URL(window.location.href);
    if (activeId) url.searchParams.set("project", activeId);
    else url.searchParams.delete("project");
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`)
      return;
    try {
      window.history.replaceState(null, "", next);
    } catch {
      return;
    }
  }, [activeId, isPillOnly]);

  useEffect(() => {
    if (!activeId) return;
    const p = projects.find((item) => item.id === activeId);
    if (p?.kind !== "video" || p.demo_mode || !p.telemetry_path) return;
    if (p.telemetry || telemetryLoadedRef.current.has(p.id)) return;
    telemetryLoadedRef.current.add(p.id);
    let cancelled = false;
    void fetchProjectTelemetry(p.id).then((telemetry) => {
      if (cancelled || !telemetry) return;
      setProjects((prev) =>
        prev.map((item) =>
          item.id === p.id && item.kind === "video" ? { ...item, telemetry } : item,
        ),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [activeId, projects]);

  useEffect(() => {
    if (!status.recording) return;
    const t = window.setInterval(() => {
      void fetchStatus().then(setStatus);
    }, 500);
    return () => window.clearInterval(t);
  }, [status.recording]);

  const flushSave = useCallback(
    async function attemptFlush(id: string): Promise<number | undefined> {
      try {
        return await queue.flush(id);
      } catch (err) {
        if (err instanceof BridgeHttpError && err.status === 409) {
          if (typeof err.currentRevision === "number") queue.setRevision(id, err.currentRevision);
          showToast("Project changed on disk — retry to overwrite", {
            error: true,
            action: {
              label: "Retry",
              run: () => void attemptFlush(id).catch(() => undefined),
            },
          });
        } else {
          showToast(errText(err, "Couldn’t save changes"), {
            error: true,
            action: {
              label: "Retry",
              run: () => void attemptFlush(id).catch(() => undefined),
            },
          });
        }
        throw err;
      }
    },
    [queue, showToast],
  );

  const commitPendingDelete = useCallback(
    (keepalive = false) => {
      const pd = pendingDeleteRef.current;
      if (!pd) return;
      window.clearTimeout(pd.timer);
      pendingDeleteRef.current = null;
      if (isSampleProject(pd.project)) return;
      queue.cancel(pd.project.id);
      const remove = () => deleteProjectRemote(pd.project.id, { keepalive });
      const run = keepalive ? remove() : queue.settle(pd.project.id).then(remove);
      void run.catch((err) => {
        if (!keepalive) showToast(errText(err, "Couldn’t delete that capture"), { error: true });
      });
    },
    [queue, showToast],
  );

  useEffect(() => {
    const onHide = () => {
      void queue.flushAll({ keepalive: true });
      commitPendingDelete(true);
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
    };
  }, [queue, commitPendingDelete]);

  const handleUpdateProject = useCallback(
    (next: ReaperProject) => {
      setProjects((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      if (isSampleProject(next)) return;
      queue.schedule(next);
    },
    [queue],
  );

  const handleExportProject = async (id: string) => {
    const p = projects.find((item) => item.id === id);
    if (p?.kind !== "video") return;
    if (isSampleProject(p)) {
      showToast("Samples can’t be exported. Record a clip first.");
      return;
    }
    showToast(`Exporting “${p.title || "Untitled"}”…`, { ms: 60_000 });
    try {
      const rev = await flushSave(id);
      const res = await exportVideoRemote(id, { preset: "sharp", fps: p.fps }, rev);
      showToast(
        `Exported ${res.output_path.split("/").pop()} · ${(res.size_bytes / (1024 * 1024)).toFixed(1)} MB`,
      );
    } catch (err) {
      showToast(errText(err, "Export failed"), { error: true });
    }
  };

  const handleDeleteProject = (id: string) => {
    commitPendingDelete();
    const index = projects.findIndex((p) => p.id === id);
    if (index < 0) return;
    const project = projects[index];
    if (!project) return;
    setProjects((prev) => prev.filter((p) => p.id !== id));
    const timer = window.setTimeout(() => commitPendingDelete(), UNDO_MS);
    pendingDeleteRef.current = { project, index, timer };
    showToast(`Deleted “${project.title || "Untitled"}”`, {
      ms: UNDO_MS,
      action: {
        label: "Undo",
        run: () => {
          const pd = pendingDeleteRef.current;
          if (!pd || pd.project.id !== id) return;
          window.clearTimeout(pd.timer);
          pendingDeleteRef.current = null;
          setProjects((prev) => {
            const copy = prev.filter((p) => p.id !== pd.project.id);
            copy.splice(Math.min(pd.index, copy.length), 0, pd.project);
            return copy;
          });
          dismissToast();
        },
      },
    });
  };

  const withBusy = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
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
      showToast("Camera unavailable — recording the screen only", { error: true });
    }
  };

  const stopWebcamCapture = async (): Promise<string | null> => {
    const mr = webcamRecorderRef.current;
    const stream = webcamStreamRef.current;
    webcamRecorderRef.current = null;
    webcamStreamRef.current = null;
    if (!mr) {
      for (const t of stream?.getTracks() ?? []) t.stop();
      return null;
    }
    return new Promise((resolve) => {
      mr.onstop = () => {
        for (const t of stream?.getTracks() ?? []) t.stop();
        const blob = new Blob(webcamChunksRef.current, { type: "video/webm" });
        webcamChunksRef.current = [];
        if (blob.size < 64) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.addEventListener(
          "loadend",
          () => resolve(typeof reader.result === "string" ? reader.result : null),
          { once: true },
        );
        reader.addEventListener("error", () => resolve(null), { once: true });
        reader.readAsDataURL(blob);
      };
      if (mr.state !== "inactive") mr.stop();
      else resolve(null);
    });
  };

  const handleCaptureScreenshot = () =>
    withBusy(async () => {
      try {
        const shot = await takeScreenshot(source, undefined, selectedWindow);
        const full: ReaperProject = normalizeProject({ ...shot, kind: "screenshot" });
        if (typeof full.revision === "number") queue.setRevision(full.id, full.revision);
        setProjects((prev) => [full, ...prev.filter((p) => p.id !== full.id)]);
        setActiveId(full.id);
      } catch (err) {
        showToast(errText(err, "Screenshot failed"), { error: true });
      }
    });

  const handleRecordToggle = () =>
    withBusy(async () => {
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
                webcam: { ...(vid.webcam ?? DEFAULT_WEBCAM), enabled: true },
              };
              const stored = await saveProjectRemote({ ...finalVid, kind: "video" });
              if (typeof stored.revision === "number")
                finalVid = { ...finalVid, revision: stored.revision };
            } catch {
              showToast("Saved the recording without the camera", { error: true });
            }
          }
          const full: ReaperProject = normalizeProject({ ...finalVid, kind: "video" });
          if (typeof full.revision === "number") queue.setRevision(full.id, full.revision);
          setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));
          setProjects((prev) => [full, ...prev.filter((p) => p.id !== full.id)]);
          setActiveId(full.id);
        } catch (err) {
          setStatus((s) => ({ ...s, recording: false, paused: false, elapsed_ms: 0 }));
          showToast(errText(err, "Couldn’t stop the recording"), { error: true });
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
        if (webcamEnabled) void startWebcamCapture();
      } catch (err) {
        showToast(errText(err, "Couldn’t start recording"), { error: true });
      }
    });

  const handleTogglePause = async () => {
    try {
      setStatus(await togglePauseRecording());
    } catch (err) {
      showToast(errText(err, "Couldn’t pause"), { error: true });
    }
  };

  const handleStartReplay = (seconds: number) =>
    withBusy(async () => {
      try {
        setStatus(
          await startReplayBuffer({
            seconds,
            fps: 60,
            audio: micEnabled ? "both" : "system",
            preset: "sharp",
          }),
        );
        showToast(`Buffering the last ${seconds >= 60 ? `${seconds / 60} min` : `${seconds} s`}`);
      } catch (err) {
        showToast(errText(err, "Couldn’t start the replay buffer"), { error: true });
      }
    });

  const handleSaveReplay = async () => {
    try {
      const res = await saveReplayBuffer();
      showToast(`Clip saved to ${res.dir}`);
    } catch (err) {
      showToast(errText(err, "Couldn’t save the clip"), { error: true });
    }
  };

  const handleStopReplay = async () => {
    try {
      setStatus(await stopReplayBuffer());
      showToast("Replay buffer stopped");
    } catch (err) {
      showToast(errText(err, "Couldn’t stop the replay buffer"), { error: true });
    }
  };

  const handlePrimaryPillAction = () => {
    if (mode === "screenshot" && !status.recording) void handleCaptureScreenshot();
    else void handleRecordToggle();
  };

  const openSample = (id: string, make: () => ReaperProject) => {
    if (!projects.some((p) => p.id === id)) setProjects((prev) => [make(), ...prev]);
    setActiveId(id);
  };

  const pillProps = {
    mode,
    source,
    micEnabled,
    webcamEnabled,
    autoZoom,
    status,
    busy,
    onModeChange: setMode,
    onToggleMic: () => setMicEnabled((mic) => !mic),
    onToggleWebcam: () => setWebcamEnabled((w) => !w),
    onToggleAutoZoom: () => setAutoZoom((z) => !z),
    onPrimaryAction: handlePrimaryPillAction,
    onTogglePause: () => void handleTogglePause(),
  };

  if (isPillOnly) {
    return (
      <div
        className="flex h-full w-full items-center justify-center p-3"
        style={{ background: "transparent" }}
      >
        <FloatingPill standalone {...pillProps} onSourceChange={setSource} />
      </div>
    );
  }

  const activeProject = projects.find((p) => p.id === activeId) ?? null;

  return (
    <div className="app-root">
      <Suspense fallback={<div className="app-loading" aria-busy="true" />}>
        {activeProject?.kind === "screenshot" ? (
          <ScreenshotEditor
            key={activeProject.id}
            project={activeProject}
            onChange={handleUpdateProject}
            onBack={() => setActiveId(null)}
          />
        ) : activeProject?.kind === "video" ? (
          <VideoEditor
            key={activeProject.id}
            project={activeProject}
            onChange={handleUpdateProject}
            onFlushSave={flushSave}
            onBack={() => setActiveId(null)}
          />
        ) : (
          <Dashboard
            projects={projects}
            capabilities={capabilities}
            status={status}
            busy={busy}
            windows={windows}
            source={source}
            selectedWindow={selectedWindow}
            micEnabled={micEnabled}
            webcamEnabled={webcamEnabled}
            autoZoom={autoZoom}
            theme={theme}
            accent={accent}
            onThemeChange={setTheme}
            onAccentChange={setAccent}
            onSourceChange={(s) => {
              setSource(s);
              if (s === "window") void fetchWindows().then(setWindows);
            }}
            onSelectWindow={setSelectedWindow}
            onToggleMic={() => setMicEnabled((mic) => !mic)}
            onToggleWebcam={() => setWebcamEnabled((w) => !w)}
            onToggleAutoZoom={() => setAutoZoom((z) => !z)}
            onOpenProject={setActiveId}
            onDeleteProject={handleDeleteProject}
            onUpdateProject={handleUpdateProject}
            onExportProject={(id) => void handleExportProject(id)}
            onToast={showToast}
            onQuickScreenshot={() => {
              setMode("screenshot");
              void handleCaptureScreenshot();
            }}
            onQuickRecord={() => {
              setMode("video");
              void handleRecordToggle();
            }}
            onTogglePause={() => void handleTogglePause()}
            onStartReplay={(s) => void handleStartReplay(s)}
            onSaveReplay={() => void handleSaveReplay()}
            onStopReplay={() => void handleStopReplay()}
            onOpenSampleVideo={() => openSample(DEMO_VIDEO_ID, createDemoVideoProject)}
            onOpenSampleScreenshot={() => openSample(DEMO_SHOT_ID, createDemoScreenshotProject)}
          />
        )}
      </Suspense>

      <div
        className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center"
        aria-live="polite"
        role="status"
      >
        <AnimatePresence initial={false} mode="popLayout">
          {toast && (
            <m.div
              key={toast.id}
              className={`toast pointer-events-auto ${toast.error ? "is-error" : ""}`}
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.14 } }}
              transition={{ type: "spring", stiffness: 520, damping: 38 }}
            >
              {toast.error ? (
                <AlertCircle className="toast-icon" strokeWidth={2} />
              ) : (
                <Check className="toast-icon" strokeWidth={2} />
              )}
              <span className="min-w-0 flex-1 truncate">{toast.text}</span>
              {toast.action ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm pressable"
                  onClick={toast.action.run}
                >
                  {toast.action.label}
                </button>
              ) : (
                <span className="w-1.5" />
              )}
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
