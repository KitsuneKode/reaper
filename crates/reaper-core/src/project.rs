use crate::telemetry::{TelemetrySidecar, ZoomKeyframe};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProjectKind {
    Screenshot,
    Video,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackdropConfig {
    pub kind: String,
    pub preset_id: String,
    pub color_a: String,
    pub color_b: String,
    pub color_c: String,
    pub angle: f64,
    #[serde(default)]
    pub noise: f64,
}

impl Default for BackdropConfig {
    fn default() -> Self {
        Self {
            kind: "gradient".into(),
            preset_id: "cobalt-dusk".into(),
            color_a: "#0f172a".into(),
            color_b: "#1d4ed8".into(),
            color_c: "#7c3aed".into(),
            angle: 135.0,
            noise: 0.04,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameStyle {
    pub padding: f64,
    pub radius: f64,
    pub shadow: f64,
    pub inset: f64,
    pub aspect: String,
    pub browser_bar: bool,
}

impl Default for FrameStyle {
    fn default() -> Self {
        Self {
            padding: 48.0,
            radius: 18.0,
            shadow: 0.65,
            inset: 0.0,
            aspect: "auto".into(),
            browser_bar: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebcamConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_webcam_shape")]
    pub shape: String,
    #[serde(default = "default_webcam_x")]
    pub x: f64,
    #[serde(default = "default_webcam_y")]
    pub y: f64,
    #[serde(default = "default_webcam_size")]
    pub size: f64,
    #[serde(default = "default_true")]
    pub mirror: bool,
    #[serde(default = "default_true")]
    pub auto_shrink_on_zoom: bool,
    #[serde(default = "default_true")]
    pub border: bool,
}

fn default_webcam_shape() -> String {
    "circle".into()
}
fn default_webcam_x() -> f64 {
    0.86
}
fn default_webcam_y() -> f64 {
    0.80
}
fn default_webcam_size() -> f64 {
    0.20
}
fn default_true() -> bool {
    true
}

impl Default for WebcamConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            shape: default_webcam_shape(),
            x: default_webcam_x(),
            y: default_webcam_y(),
            size: default_webcam_size(),
            mirror: true,
            auto_shrink_on_zoom: true,
            border: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnnotationItem {
    pub id: String,
    pub kind: String,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    pub color: String,
    pub stroke_width: f64,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub step_number: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotProject {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub image_path: String,
    pub width: u32,
    pub height: u32,
    pub backdrop: BackdropConfig,
    pub frame: FrameStyle,
    pub annotations: Vec<AnnotationItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoTrimRange {
    pub start_ms: u64,
    pub end_ms: u64,
    #[serde(default)]
    pub cuts: Vec<[u64; 2]>,
    #[serde(default = "default_speed")]
    pub speed: f64,
}

fn default_speed() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ChapterMarker {
    pub t_ms: u64,
    pub title: String,
}

fn default_transition() -> String {
    "cut".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoProject {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub video_path: String,
    #[serde(default)]
    pub proxy_path: Option<String>,
    #[serde(default)]
    pub webcam_path: Option<String>,
    pub telemetry_path: Option<String>,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub duration_ms: u64,
    pub backdrop: BackdropConfig,
    pub frame: FrameStyle,
    pub trim: VideoTrimRange,
    pub zooms: Vec<ZoomKeyframe>,
    #[serde(default)]
    pub chapters: Vec<ChapterMarker>,
    #[serde(default = "default_transition")]
    pub transition: String,
    pub smooth_cursor: bool,
    pub click_ripples: bool,
    pub show_keystrokes: bool,
    pub cursor_scale: f64,
    #[serde(default)]
    pub webcam: WebcamConfig,
    #[serde(default)]
    pub telemetry: Option<TelemetrySidecar>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ReaperProject {
    Screenshot(ScreenshotProject),
    Video(VideoProject),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectSummary {
    pub id: String,
    pub kind: ProjectKind,
    pub title: String,
    pub created_at: String,
    pub media_path: String,
    pub width: u32,
    pub height: u32,
    pub duration_ms: Option<u64>,
    pub annotation_count: usize,
    pub zoom_count: usize,
}

pub fn sanitize_filename(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("filename must be 1..128 characters".into());
    }
    if trimmed.starts_with('.') || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") {
        return Err("invalid filename".into());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err("filename contains disallowed characters".into());
    }
    Ok(trimmed.to_string())
}

pub fn validate_project_id(raw: &str) -> Result<String, String> {
    let clean = sanitize_filename(raw)?;
    if clean.contains('.') {
        return Err("project id cannot contain dots".into());
    }
    Ok(clean)
}

pub fn data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("REAPER_DATA_DIR") {
        return PathBuf::from(custom);
    }
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("reaper")
}

pub fn media_dir() -> PathBuf {
    let dir = data_dir().join("media");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn projects_dir() -> PathBuf {
    let dir = data_dir().join("projects");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn exports_dir() -> PathBuf {
    let base = dirs::video_dir().unwrap_or_else(data_dir);
    let dir = base.join("Reaper");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn new_id(prefix: &str) -> String {
    let short = &Uuid::new_v4().simple().to_string()[..10];
    format!("{prefix}-{short}")
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

pub fn project_file(dir: &Path, id: &str) -> Result<PathBuf, std::io::Error> {
    let safe = validate_project_id(id)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidInput, e))?;
    Ok(dir.join(format!("{safe}.reaper.json")))
}

pub fn save_project(dir: &Path, project: &ReaperProject) -> Result<PathBuf, std::io::Error> {
    fs::create_dir_all(dir)?;
    let id = match project {
        ReaperProject::Screenshot(s) => &s.id,
        ReaperProject::Video(v) => &v.id,
    };
    let safe = validate_project_id(id)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidInput, e))?;
    let path = dir.join(format!("{safe}.reaper.json"));
    let tmp = dir.join(format!(".{safe}.tmp"));
    let body = serde_json::to_string_pretty(project)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    fs::write(&tmp, body)?;
    fs::rename(&tmp, &path)?;
    Ok(path)
}

pub fn load_project(dir: &Path, id: &str) -> Result<ReaperProject, std::io::Error> {
    let path = project_file(dir, id)?;
    let raw = fs::read_to_string(&path)?;
    serde_json::from_str(&raw).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
}

pub fn delete_project(dir: &Path, id: &str) -> Result<(), std::io::Error> {
    let path = project_file(dir, id)?;
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn list_projects_full(dir: &Path) -> Vec<ReaperProject> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.ends_with(".reaper.json"))
        {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&p) else {
            continue;
        };
        if let Ok(proj) = serde_json::from_str::<ReaperProject>(&raw) {
            items.push(proj);
        }
    }
    items.sort_by(|a, b| {
        let ca = match a {
            ReaperProject::Screenshot(s) => &s.created_at,
            ReaperProject::Video(v) => &v.created_at,
        };
        let cb = match b {
            ReaperProject::Screenshot(s) => &s.created_at,
            ReaperProject::Video(v) => &v.created_at,
        };
        cb.cmp(ca)
    });
    items
}

pub fn list_projects(dir: &Path) -> Vec<ProjectSummary> {
    list_projects_full(dir)
        .into_iter()
        .map(|proj| match proj {
            ReaperProject::Screenshot(s) => ProjectSummary {
                id: s.id,
                kind: ProjectKind::Screenshot,
                title: s.title,
                created_at: s.created_at,
                media_path: s.image_path,
                width: s.width,
                height: s.height,
                duration_ms: None,
                annotation_count: s.annotations.len(),
                zoom_count: 0,
            },
            ReaperProject::Video(v) => ProjectSummary {
                id: v.id,
                kind: ProjectKind::Video,
                title: v.title,
                created_at: v.created_at,
                media_path: v.video_path,
                width: v.width,
                height: v.height,
                duration_ms: Some(v.duration_ms),
                annotation_count: 0,
                zoom_count: v.zooms.len(),
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_screenshot_project_preserves_editable_annotations() {
        let tmp = std::env::temp_dir().join(format!("reaper-proj-test-{}", Uuid::new_v4()));
        let shot = ReaperProject::Screenshot(ScreenshotProject {
            id: "shot-1".into(),
            title: "Launch Hero".into(),
            created_at: now_iso(),
            image_path: "/tmp/hero.png".into(),
            width: 1920,
            height: 1080,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle::default(),
            annotations: vec![AnnotationItem {
                id: "ann-1".into(),
                kind: "arrow".into(),
                x1: 0.2,
                y1: 0.3,
                x2: 0.6,
                y2: 0.5,
                color: "#3b82f6".into(),
                stroke_width: 4.0,
                text: None,
                step_number: None,
            }],
        });
        save_project(&tmp, &shot).unwrap();
        let loaded = load_project(&tmp, "shot-1").unwrap();
        let list = list_projects(&tmp);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].annotation_count, 1);
        match loaded {
            ReaperProject::Screenshot(s) => assert_eq!(s.annotations[0].kind, "arrow"),
            _ => panic!("expected screenshot"),
        }
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn sanitize_filename_blocks_path_traversal_and_special_chars() {
        assert_eq!(sanitize_filename("shot-abc123.png").unwrap(), "shot-abc123.png");
        assert!(sanitize_filename("../.bashrc").is_err());
        assert!(sanitize_filename("/etc/passwd").is_err());
        assert!(sanitize_filename("sub/file.png").is_err());
        assert!(sanitize_filename("..").is_err());
        assert!(sanitize_filename(".hidden").is_err());
        assert!(sanitize_filename("bad file.png").is_err());
        assert!(validate_project_id("vid-12345").is_ok());
        assert!(validate_project_id("../escape").is_err());
        assert!(validate_project_id("vid.evil").is_err());
    }
}
