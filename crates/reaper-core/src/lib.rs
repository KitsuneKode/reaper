pub mod ai_cut;
pub mod cameras;
pub mod capture;
pub mod export;
pub mod hypr;
pub mod project;
pub mod telemetry;

pub use ai_cut::{
    analyze_video_project, apply_agent_patch, AgentVideoPatch, AnalysisReport, AnalyzeOptions,
    CutSuggestion, TranscriptWord,
};
pub use cameras::{list_cameras, CameraDevice, CameraInventory};
pub use capture::{
    background_jobs_running, CaptureCapabilities, CaptureMode, CaptureSource, RecordStartOptions, RecorderController,
    RecordingStatus, ReplayOptions, ScreenshotOptions,
};
pub use export::{build_nvenc_export_args, ExportOptions, ExportPreset, ExportResult};
pub use hypr::{HyprClient, HyprMonitor, Rect};
pub use project::{
    owned_media_path, AnnotationItem, BackdropConfig, ChapterMarker, FrameStyle, ProjectKind, ProjectSummary,
    ReaperProject, ScreenshotProject, VideoProject, VideoTrimRange, WebcamConfig,
};
pub use telemetry::{
    generate_auto_zooms, smooth_cursor_samples, CursorSample, EasingStyle, KeystrokeEvent,
    TelemetrySidecar, ZoomKeyframe,
};
