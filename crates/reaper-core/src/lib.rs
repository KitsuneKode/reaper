pub mod capture;
pub mod export;
pub mod hypr;
pub mod project;
pub mod telemetry;

pub use capture::{
    CaptureCapabilities, CaptureMode, CaptureSource, RecordStartOptions, RecorderController,
    RecordingStatus, ReplayOptions, ScreenshotOptions,
};
pub use export::{build_nvenc_export_args, ExportOptions, ExportPreset, ExportResult};
pub use hypr::{HyprClient, HyprMonitor, Rect};
pub use project::{
    AnnotationItem, BackdropConfig, FrameStyle, ProjectKind, ProjectSummary, ReaperProject,
    ScreenshotProject, VideoProject, VideoTrimRange,
};
pub use telemetry::{
    generate_auto_zooms, smooth_cursor_samples, CursorSample, EasingStyle, KeystrokeEvent,
    TelemetrySidecar, ZoomKeyframe,
};
