import type {
  CaptureCapabilities,
  CaptureSource,
  ExportPreset,
  ReaperProject,
  RecordingStatus,
  ScreenshotProject,
  VideoProject,
} from "./types";

const BRIDGE_BASE = "http://127.0.0.1:1421";

function hasTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BRIDGE_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json() as Promise<T>;
}

export async function fetchCapabilities(): Promise<CaptureCapabilities> {
  try {
    if (hasTauri()) return await tauriInvoke<CaptureCapabilities>("get_capabilities");
    return await httpJson<CaptureCapabilities>("/api/capabilities");
  } catch {
    return {
      has_grim: true,
      has_slurp: true,
      has_gsr: true,
      has_ffmpeg: true,
      has_wl_copy: true,
      has_nvenc: true,
      has_av1: true,
      monitors: ["eDP-1", "DP-3"],
    };
  }
}

export async function fetchStatus(): Promise<RecordingStatus> {
  try {
    if (hasTauri()) return await tauriInvoke<RecordingStatus>("get_status");
    return await httpJson<RecordingStatus>("/api/status");
  } catch {
    return {
      recording: false,
      paused: false,
      replay_active: false,
      elapsed_ms: 0,
      fps: 60,
      preset: "sharp",
    };
  }
}

export async function takeScreenshot(source: CaptureSource, display?: string): Promise<ScreenshotProject> {
  const opts = { source, display: display || null, copy_raw: false };
  if (hasTauri()) return tauriInvoke<ScreenshotProject>("take_screenshot", { opts });
  return httpJson<ScreenshotProject>("/api/screenshot", { method: "POST", body: JSON.stringify(opts) });
}

export async function startRecording(opts: {
  source: CaptureSource;
  fps: number;
  audio: string;
  preset: string;
  display?: string;
  track_cursor: boolean;
  auto_zoom: boolean;
}): Promise<RecordingStatus> {
  if (hasTauri()) return tauriInvoke<RecordingStatus>("start_recording", { opts });
  return httpJson<RecordingStatus>("/api/record/start", { method: "POST", body: JSON.stringify(opts) });
}

export async function stopRecording(): Promise<VideoProject> {
  if (hasTauri()) return tauriInvoke<VideoProject>("stop_recording");
  return httpJson<VideoProject>("/api/record/stop", { method: "POST" });
}

export async function togglePauseRecording(): Promise<RecordingStatus> {
  if (hasTauri()) return tauriInvoke<RecordingStatus>("toggle_pause");
  return httpJson<RecordingStatus>("/api/record/pause", { method: "POST" });
}

export async function saveProjectRemote(project: ReaperProject): Promise<void> {
  try {
    if (hasTauri()) {
      await tauriInvoke("save_project_cmd", { project });
      return;
    }
    await httpJson("/api/projects", { method: "POST", body: JSON.stringify(project) });
  } catch {
    // Local in-memory session continues seamlessly when bridge is offline.
  }
}

export async function exportPng(dataUrl: string, filename: string, copy: boolean): Promise<{ path?: string; copied: boolean }> {
  try {
    if (hasTauri()) {
      return await tauriInvoke("export_png_cmd", { dataUrl, filename, copy });
    }
    return await httpJson("/api/export/png", {
      method: "POST",
      body: JSON.stringify({ data_url: dataUrl, filename, copy }),
    });
  } catch {
    if (copy && navigator.clipboard && "ClipboardItem" in window) {
      const blob = await (await fetch(dataUrl)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return { copied: true };
    }
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    a.click();
    return { path: filename, copied: false };
  }
}

export async function exportVideoRemote(
  projectId: string,
  options: { preset: ExportPreset; fps: number; max_height?: number; output_name?: string }
): Promise<{ output_path: string; size_bytes: number }> {
  if (hasTauri()) {
    return tauriInvoke("export_video_cmd", { projectId, options });
  }
  return httpJson("/api/export/video", {
    method: "POST",
    body: JSON.stringify({ project_id: projectId, options }),
  });
}
