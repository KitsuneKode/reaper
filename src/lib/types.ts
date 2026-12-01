export type ThemeMode = "dark" | "light";
export type AccentId = "cobalt" | "ultraviolet" | "emerald" | "amber" | "rose";
export type CaptureMode = "screenshot" | "video";
export type CaptureSource = "region" | "window" | "screen";
export type EasingStyle = "quick" | "smooth" | "mellow";
export type ExportPreset = "share" | "sharp" | "showcase" | "gif";
export type AnnotationTool = "select" | "arrow" | "rect" | "highlight" | "blur" | "step" | "text";
export type WebcamShape = "circle" | "squircle" | "rounded";
export type TransitionStyle = "cut" | "fade" | "dissolve" | "zoom-punch";

export interface ChapterMarker {
  t_ms: number;
  title: string;
}

export interface CutSuggestion {
  start_ms: number;
  end_ms: number;
  reason: string;
  label: string;
}

export interface AnalysisReport {
  cuts: CutSuggestion[];
  chapters: ChapterMarker[];
  total_saved_ms: number;
  applied: boolean;
}

export interface CameraDevice {
  device: string;
  name: string;
  is_virtual: boolean;
  is_iphone_candidate: boolean;
}

export interface CameraInventory {
  devices: CameraDevice[];
  has_v4l2loopback: boolean;
  has_usbmuxd: boolean;
  iphone_bridge_hint: string;
}

export interface BackdropConfig {
  kind: "gradient" | "solid" | "mesh" | "transparent";
  preset_id: string;
  color_a: string;
  color_b: string;
  color_c: string;
  angle: number;
  noise?: number;
}

export interface FrameStyle {
  padding: number;
  radius: number;
  shadow: number;
  inset: number;
  aspect: "auto" | "16:9" | "4:3" | "1:1" | "9:16";
  browser_bar: boolean;
}

export interface WebcamConfig {
  enabled: boolean;
  shape: WebcamShape;
  x: number;
  y: number;
  size: number;
  mirror: boolean;
  auto_shrink_on_zoom: boolean;
  border: boolean;
}

export interface AnnotationItem {
  id: string;
  kind: Exclude<AnnotationTool, "select">;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  stroke_width: number;
  text?: string;
  step_number?: number;
}

export interface CursorSample {
  t_ms: number;
  x: number;
  y: number;
  clicked: boolean;
  button?: string | null;
}

export interface KeystrokeEvent {
  t_ms: number;
  label: string;
}

export interface ZoomKeyframe {
  id: string;
  start_ms: number;
  end_ms: number;
  target_x: number;
  target_y: number;
  scale: number;
  easing: EasingStyle;
  auto?: boolean;
}

export interface TelemetrySidecar {
  version: number;
  width: number;
  height: number;
  fps: number;
  duration_ms: number;
  samples: CursorSample[];
  keystrokes: KeystrokeEvent[];
}

export interface ScreenshotProject {
  kind: "screenshot";
  id: string;
  title: string;
  created_at: string;
  image_path: string;
  width: number;
  height: number;
  backdrop: BackdropConfig;
  frame: FrameStyle;
  annotations: AnnotationItem[];
  demo_seed?: "dashboard" | "code";
}

export interface VideoTrimRange {
  start_ms: number;
  end_ms: number;
  cuts: [number, number][];
  speed: number;
}

export interface VideoProject {
  kind: "video";
  id: string;
  title: string;
  created_at: string;
  video_path: string;
  proxy_path?: string | null;
  webcam_path?: string | null;
  telemetry_path?: string | null;
  width: number;
  height: number;
  fps: number;
  duration_ms: number;
  backdrop: BackdropConfig;
  frame: FrameStyle;
  trim: VideoTrimRange;
  zooms: ZoomKeyframe[];
  chapters?: ChapterMarker[];
  transition?: TransitionStyle;
  smooth_cursor: boolean;
  click_ripples: boolean;
  show_keystrokes: boolean;
  cursor_scale: number;
  webcam?: WebcamConfig;
  telemetry?: TelemetrySidecar | null;
  demo_mode?: boolean;
}

export type ReaperProject = ScreenshotProject | VideoProject;

export interface HyprWindow {
  address: string;
  class: string;
  title: string;
  at: [number, number];
  size: [number, number];
  mapped?: boolean;
  hidden?: boolean;
  floating?: boolean;
}

export interface CaptureCapabilities {
  has_grim: boolean;
  has_slurp: boolean;
  has_gsr: boolean;
  has_ffmpeg: boolean;
  has_wl_copy: boolean;
  has_nvenc: boolean;
  has_av1: boolean;
  monitors: string[];
  bridge_connected: boolean;
}

export interface RecordingStatus {
  recording: boolean;
  paused: boolean;
  replay_active: boolean;
  elapsed_ms: number;
  active_project_id?: string | null;
  source?: CaptureSource | null;
  fps: number;
  preset: string;
}

export const DEFAULT_WEBCAM: WebcamConfig = {
  enabled: false,
  shape: "circle",
  x: 0.86,
  y: 0.79,
  size: 0.21,
  mirror: true,
  auto_shrink_on_zoom: true,
  border: true,
};
