import type {
  AnalysisReport,
  CameraInventory,
  CaptureCapabilities,
  CaptureSource,
  ExportPreset,
  HyprWindow,
  ReaperProject,
  RecordingStatus,
  ScreenshotProject,
  VideoProject,
} from "./types";

function bridgeBase(): string {
  if (typeof window !== "undefined" && window.location.protocol.startsWith("http") && window.location.port !== "1420") {
    return window.location.origin;
  }
  return "http://127.0.0.1:1421";
}

function hasTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getBridgeToken(): string {
  if (typeof window !== "undefined") {
    const fromUrl = new URLSearchParams(window.location.search).get("token");
    if (fromUrl) {
      try {
        window.sessionStorage.setItem("reaper_bridge_token", fromUrl);
      } catch {
        // ignore storage restrictions
      }
      return fromUrl;
    }
    try {
      const cached = window.sessionStorage.getItem("reaper_bridge_token");
      if (cached) return cached;
    } catch {
      // ignore
    }
  }
  const envTok = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_REAPER_TOKEN;
  return envTok || "";
}

export function mediaUrl(absPath?: string | null): string | null {
  if (!absPath) return null;
  if (absPath.startsWith("http://") || absPath.startsWith("https://") || absPath.startsWith("blob:") || absPath.startsWith("data:")) {
    return absPath;
  }
  if (hasTauri()) {
    return `asset://localhost/${encodeURIComponent(absPath)}`;
  }
  const base = absPath.split("/").pop();
  if (!base) return null;
  const tok = getBridgeToken();
  const q = tok ? `?token=${encodeURIComponent(tok)}` : "";
  return `${bridgeBase()}/api/media/${encodeURIComponent(base)}${q}`;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const tok = getBridgeToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(tok ? { "X-Reaper-Token": tok } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };
  const res = await fetch(`${bridgeBase()}${path}`, {
    ...init,
    headers,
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
      has_grim: false,
      has_slurp: false,
      has_gsr: false,
      has_ffmpeg: false,
      has_wl_copy: false,
      has_nvenc: false,
      has_av1: false,
      monitors: [],
      bridge_connected: false,
    };
  }
}

export async function fetchWindows(): Promise<HyprWindow[]> {
  try {
    if (hasTauri()) return await tauriInvoke<HyprWindow[]>("list_windows_cmd");
    return await httpJson<HyprWindow[]>("/api/windows");
  } catch {
    return [];
  }
}

export async function fetchCameras(): Promise<CameraInventory> {
  try {
    return await httpJson<CameraInventory>("/api/cameras");
  } catch {
    return {
      devices: [],
      has_v4l2loopback: false,
      has_usbmuxd: false,
      iphone_bridge_hint: "Run `reaper iphone-cam --status` to inspect connected cameras.",
    };
  }
}

export async function analyzeVideoRemote(
  projectId: string,
  apply = true
): Promise<AnalysisReport> {
  return httpJson<AnalysisReport>(`/api/projects/${encodeURIComponent(projectId)}/analyze`, {
    method: "POST",
    body: JSON.stringify({ apply }),
  });
}

export async function patchVideoRemote(
  projectId: string,
  patch: Record<string, unknown>
): Promise<VideoProject> {
  return httpJson<VideoProject>(`/api/projects/${encodeURIComponent(projectId)}/patch`, {
    method: "POST",
    body: JSON.stringify(patch),
  });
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

export async function listProjectsRemote(): Promise<ReaperProject[]> {
  if (hasTauri()) return tauriInvoke<ReaperProject[]>("list_projects_cmd");
  return httpJson<ReaperProject[]>("/api/projects");
}

export async function deleteProjectRemote(id: string): Promise<void> {
  if (hasTauri()) {
    await tauriInvoke("delete_project_cmd", { id });
    return;
  }
  await httpJson(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function takeScreenshot(
  source: CaptureSource,
  display?: string,
  windowAddress?: string | null
): Promise<ScreenshotProject> {
  const opts = {
    source,
    display: display || null,
    window_address: windowAddress || null,
    copy_raw: false,
  };
  if (hasTauri()) return tauriInvoke<ScreenshotProject>("take_screenshot", { opts });
  return httpJson<ScreenshotProject>("/api/screenshot", { method: "POST", body: JSON.stringify(opts) });
}

export async function startRecording(opts: {
  source: CaptureSource;
  fps: number;
  audio: string;
  preset: string;
  display?: string;
  window_address?: string | null;
  track_cursor: boolean;
  auto_zoom: boolean;
  webcam_enabled?: boolean;
}): Promise<RecordingStatus> {
  if (hasTauri()) return tauriInvoke<RecordingStatus>("start_recording", { opts });
  return httpJson<RecordingStatus>("/api/record/start", { method: "POST", body: JSON.stringify(opts) });
}

export async function stopRecording(): Promise<VideoProject> {
  if (hasTauri()) return tauriInvoke<VideoProject>("stop_recording");
  return httpJson<VideoProject>("/api/record/stop", { method: "POST", body: "{}" });
}

export async function togglePauseRecording(): Promise<RecordingStatus> {
  if (hasTauri()) return tauriInvoke<RecordingStatus>("toggle_pause");
  return httpJson<RecordingStatus>("/api/record/pause", { method: "POST", body: "{}" });
}

export async function startReplayBuffer(opts: {
  seconds: number;
  fps: number;
  audio: string;
  preset: string;
  display?: string;
}): Promise<RecordingStatus> {
  if (hasTauri()) return tauriInvoke<RecordingStatus>("start_replay_cmd", { opts });
  return httpJson<RecordingStatus>("/api/replay/start", { method: "POST", body: JSON.stringify(opts) });
}

export async function saveReplayBuffer(): Promise<{ ok: boolean; dir: string }> {
  if (hasTauri()) {
    const dir = await tauriInvoke<string>("save_replay_cmd");
    return { ok: true, dir };
  }
  return httpJson<{ ok: boolean; dir: string }>("/api/replay/save", { method: "POST", body: "{}" });
}

export async function stopReplayBuffer(): Promise<RecordingStatus> {
  if (hasTauri()) return tauriInvoke<RecordingStatus>("stop_replay_cmd");
  return httpJson<RecordingStatus>("/api/replay/stop", { method: "POST", body: "{}" });
}

export async function saveWebcamRecording(
  projectId: string,
  dataUrl: string
): Promise<{ webcam_path: string }> {
  if (hasTauri()) {
    return tauriInvoke<{ webcam_path: string }>("save_webcam_cmd", { projectId, dataUrl });
  }
  return httpJson<{ webcam_path: string }>("/api/media/webcam", {
    method: "POST",
    body: JSON.stringify({ project_id: projectId, data_url: dataUrl }),
  });
}

export async function saveProjectRemote(project: ReaperProject): Promise<void> {
  if (hasTauri()) {
    await tauriInvoke("save_project_cmd", { project });
    return;
  }
  await httpJson("/api/projects", { method: "POST", body: JSON.stringify(project) });
}

export async function exportPng(
  dataUrl: string,
  filename: string,
  copy: boolean
): Promise<{ path?: string; copied: boolean }> {
  try {
    if (hasTauri()) {
      return await tauriInvoke("export_png_cmd", { dataUrl, filename, copy });
    }
    return await httpJson("/api/export/png", {
      method: "POST",
      body: JSON.stringify({ data_url: dataUrl, filename, copy }),
    });
  } catch (err) {
    if (copy && navigator.clipboard && "ClipboardItem" in window) {
      const blob = await (await fetch(dataUrl)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return { copied: true };
    }
    if (err instanceof Error) throw err;
    throw new Error("PNG export failed");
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
