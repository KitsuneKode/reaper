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
  TelemetrySidecar,
  VideoProject,
} from "./types";

function bridgeBase(): string {
  if (
    typeof window !== "undefined" &&
    window.location.protocol.startsWith("http") &&
    window.location.port !== "1420"
  ) {
    return window.location.origin;
  }
  return "http://127.0.0.1:1421";
}

let devBridgeToken = "";

export function getBridgeToken(): string {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("token");
    if (fromUrl) {
      devBridgeToken = fromUrl;
      params.delete("token");
      const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}${window.location.hash}`;
      try {
        window.history.replaceState(null, "", clean);
      } catch {
        // ignore history restrictions
      }
      return devBridgeToken;
    }
  }
  return devBridgeToken;
}

export function mediaUrl(absPath?: string | null): string | null {
  if (!absPath) return null;
  if (
    absPath.startsWith("http://") ||
    absPath.startsWith("https://") ||
    absPath.startsWith("blob:") ||
    absPath.startsWith("data:")
  ) {
    return absPath;
  }
  const base = absPath.split("/").pop();
  if (!base) return null;
  const tok = getBridgeToken();
  const q = tok ? `?token=${encodeURIComponent(tok)}` : "";
  return `${bridgeBase()}/api/media/${encodeURIComponent(base)}${q}`;
}

export class BridgeHttpError extends Error {
  status: number;
  currentRevision?: number;

  constructor(message: string, status: number, currentRevision?: number) {
    super(message);
    this.name = "BridgeHttpError";
    this.status = status;
    this.currentRevision = currentRevision;
  }
}

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const tok = getBridgeToken();
  const extraHeaders = init?.headers as Record<string, string> | undefined;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(tok ? { "X-Reaper-Token": tok } : undefined),
    ...extraHeaders,
  };
  const res = await fetch(`${bridgeBase()}${path}`, {
    credentials: "include",
    ...init,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: res.statusText }))) as {
      error?: string;
      current_revision?: number;
    };
    throw new BridgeHttpError(err.error || res.statusText, res.status, err.current_revision);
  }
  return res.json() as Promise<T>;
}

export async function fetchCapabilities(): Promise<CaptureCapabilities> {
  try {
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

export async function fetchProjectPeaks(projectId: string): Promise<number[] | null> {
  try {
    return await httpJson<number[] | null>(`/api/projects/${encodeURIComponent(projectId)}/peaks`);
  } catch {
    return null;
  }
}

export async function fetchProjectTelemetry(projectId: string): Promise<TelemetrySidecar | null> {
  try {
    return await httpJson<TelemetrySidecar | null>(
      `/api/projects/${encodeURIComponent(projectId)}/telemetry`,
    );
  } catch {
    return null;
  }
}

export async function renderAudioMixRemote(
  projectId: string,
  config: import("./types").AudioMixConfig,
): Promise<{ preview_audio_path: string | null; lufs: number | null; revision?: number }> {
  return httpJson(`/api/projects/${encodeURIComponent(projectId)}/audio-mix`, {
    method: "POST",
    body: JSON.stringify(config),
  });
}

export async function analyzeVideoRemote(projectId: string, apply = true): Promise<AnalysisReport> {
  return httpJson<AnalysisReport>(`/api/projects/${encodeURIComponent(projectId)}/analyze`, {
    method: "POST",
    body: JSON.stringify({ apply }),
  });
}

export async function patchVideoRemote(
  projectId: string,
  patch: Record<string, unknown>,
): Promise<VideoProject> {
  return httpJson<VideoProject>(`/api/projects/${encodeURIComponent(projectId)}/patch`, {
    method: "POST",
    body: JSON.stringify(patch),
  });
}

export async function fetchStatus(): Promise<RecordingStatus> {
  try {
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
  return httpJson<ReaperProject[]>("/api/projects");
}

export interface StudioSyncState {
  seq: number;
  open_seq: number;
  open_project: string | null;
}

export async function fetchStudioSync(): Promise<StudioSyncState | null> {
  try {
    return await httpJson<StudioSyncState>("/api/studio/sync");
  } catch {
    return null;
  }
}

export async function deleteProjectRemote(
  id: string,
  opts: { keepalive?: boolean } = {},
): Promise<void> {
  await httpJson(`/api/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
    keepalive: opts.keepalive,
  });
}

export async function takeScreenshot(
  source: CaptureSource,
  display?: string,
  windowAddress?: string | null,
): Promise<ScreenshotProject> {
  const opts = {
    source,
    display: display || null,
    window_address: windowAddress || null,
    copy_raw: false,
  };
  return httpJson<ScreenshotProject>("/api/screenshot", {
    method: "POST",
    body: JSON.stringify(opts),
  });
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
  return httpJson<RecordingStatus>("/api/record/start", {
    method: "POST",
    body: JSON.stringify(opts),
  });
}

export async function stopRecording(): Promise<VideoProject> {
  return httpJson<VideoProject>("/api/record/stop", { method: "POST", body: "{}" });
}

export async function togglePauseRecording(): Promise<RecordingStatus> {
  return httpJson<RecordingStatus>("/api/record/pause", { method: "POST", body: "{}" });
}

export async function startReplayBuffer(opts: {
  seconds: number;
  fps: number;
  audio: string;
  preset: string;
  display?: string;
}): Promise<RecordingStatus> {
  return httpJson<RecordingStatus>("/api/replay/start", {
    method: "POST",
    body: JSON.stringify(opts),
  });
}

export async function saveReplayBuffer(): Promise<{ ok: boolean; dir: string }> {
  return httpJson<{ ok: boolean; dir: string }>("/api/replay/save", {
    method: "POST",
    body: "{}",
  });
}

export async function stopReplayBuffer(): Promise<RecordingStatus> {
  return httpJson<RecordingStatus>("/api/replay/stop", { method: "POST", body: "{}" });
}

export async function saveProjectRemote(
  project: ReaperProject,
  opts: { keepalive?: boolean; expectedRevision?: number } = {},
): Promise<ReaperProject> {
  const payload =
    project.kind === "video" && project.telemetry_path ? { ...project, telemetry: null } : project;
  const body = JSON.stringify(payload);
  const keepalive = Boolean(opts.keepalive) && body.length < 60_000;
  const headers: Record<string, string> = {};
  if (typeof opts.expectedRevision === "number") {
    headers["If-Match"] = `"${opts.expectedRevision}"`;
  }
  return httpJson<ReaperProject>("/api/projects", {
    method: "POST",
    body,
    keepalive,
    headers,
  });
}

export async function ocrImageRemote(
  imagePath: string,
  copy = true,
): Promise<{ text: string; copied: boolean }> {
  return httpJson("/api/ocr", {
    method: "POST",
    body: JSON.stringify({ image_path: imagePath, copy }),
  });
}

export async function exportPng(
  dataUrl: string,
  filename: string,
  copy: boolean,
): Promise<{ path?: string; copied: boolean }> {
  try {
    return await httpJson("/api/export/png", {
      method: "POST",
      body: JSON.stringify({ data_url: dataUrl, filename, copy }),
    });
  } catch (err) {
    if (copy && navigator.clipboard && "ClipboardItem" in window) {
      const dataRes = await fetch(dataUrl);
      if (!dataRes.ok) {
        throw new Error(`PNG decode failed (${dataRes.status})`, { cause: err });
      }
      const blob = await dataRes.blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return { copied: true };
    }
    if (err instanceof Error) throw err;
    throw new Error("PNG export failed", { cause: err });
  }
}

export async function revealInFiles(path: string): Promise<void> {
  await httpJson<{ ok: boolean }>("/api/reveal", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

export type RevealFolder = "exports" | "screenshots";

export async function revealFolder(folder: RevealFolder): Promise<void> {
  await httpJson<{ ok: boolean }>("/api/reveal", {
    method: "POST",
    body: JSON.stringify({ folder }),
  });
}

export async function exportVideoRemote(
  projectId: string,
  options: { preset: ExportPreset; fps: number; max_height?: number; output_name?: string },
  expectedRevision?: number,
): Promise<{ output_path: string; size_bytes: number }> {
  return httpJson("/api/export/video", {
    method: "POST",
    body: JSON.stringify({
      project_id: projectId,
      options,
      ...(typeof expectedRevision === "number" ? { expected_revision: expectedRevision } : {}),
    }),
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("could not read the recording")),
    );
    reader.readAsDataURL(blob);
  });
}

export async function uploadVoiceOver(projectId: string, take: Blob): Promise<string> {
  const data_url = await blobToDataUrl(take);
  const res = await httpJson<{ path: string }>("/api/media/voiceover", {
    method: "POST",
    body: JSON.stringify({ project_id: projectId, data_url }),
  });
  return res.path;
}
