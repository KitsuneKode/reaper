use crate::hypr::{active_window, cursor_position, focused_monitor, list_monitors, Rect};
use crate::project::{
    data_dir, new_id, now_iso, projects_dir, save_project, BackdropConfig, FrameStyle,
    ReaperProject, ScreenshotProject, VideoProject, VideoTrimRange,
};
use crate::telemetry::{generate_auto_zooms, CursorSample, TelemetrySidecar};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CaptureMode {
    Screenshot,
    Video,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CaptureSource {
    Region,
    Window,
    Screen,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptureCapabilities {
    pub has_grim: bool,
    pub has_slurp: bool,
    pub has_gsr: bool,
    pub has_ffmpeg: bool,
    pub has_wl_copy: bool,
    pub has_nvenc: bool,
    pub has_av1: bool,
    pub monitors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotOptions {
    pub source: CaptureSource,
    #[serde(default)]
    pub display: Option<String>,
    #[serde(default)]
    pub copy_raw: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordStartOptions {
    pub source: CaptureSource,
    #[serde(default = "default_fps")]
    pub fps: u32,
    #[serde(default = "default_audio")]
    pub audio: String,
    #[serde(default = "default_preset")]
    pub preset: String,
    #[serde(default)]
    pub display: Option<String>,
    #[serde(default = "default_true")]
    pub track_cursor: bool,
    #[serde(default = "default_true")]
    pub auto_zoom: bool,
}

fn default_fps() -> u32 {
    60
}
fn default_audio() -> String {
    "system".into()
}
fn default_preset() -> String {
    "sharp".into()
}
fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReplayOptions {
    pub seconds: u32,
    pub fps: u32,
    pub audio: String,
    pub preset: String,
    pub display: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RecordingStatus {
    pub recording: bool,
    pub paused: bool,
    pub replay_active: bool,
    pub elapsed_ms: u64,
    pub active_project_id: Option<String>,
    pub source: Option<CaptureSource>,
    pub fps: u32,
    pub preset: String,
}

struct ActiveRecording {
    project_id: String,
    video_path: PathBuf,
    telemetry_path: PathBuf,
    child: Child,
    started_at: Instant,
    paused: bool,
    source: CaptureSource,
    fps: u32,
    preset: String,
    width: u32,
    height: u32,
    auto_zoom: bool,
    stop_telemetry: Arc<AtomicBool>,
    samples: Arc<Mutex<Vec<CursorSample>>>,
}

pub struct RecorderController {
    active: Mutex<Option<ActiveRecording>>,
    replay_child: Mutex<Option<Child>>,
}

impl Default for RecorderController {
    fn default() -> Self {
        Self::new()
    }
}

impl RecorderController {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
            replay_child: Mutex::new(None),
        }
    }

    pub fn capabilities(&self) -> CaptureCapabilities {
        let has_cmd = |name: &str| {
            Command::new("which")
                .arg(name)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|s| s.success())
        };
        let enc_list = Command::new("ffmpeg")
            .args(["-hide_banner", "-encoders"])
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
            .unwrap_or_default();
        CaptureCapabilities {
            has_grim: has_cmd("grim"),
            has_slurp: has_cmd("slurp"),
            has_gsr: has_cmd("gpu-screen-recorder"),
            has_ffmpeg: has_cmd("ffmpeg"),
            has_wl_copy: has_cmd("wl-copy"),
            has_nvenc: enc_list.contains("hevc_nvenc") || enc_list.contains("h264_nvenc"),
            has_av1: enc_list.contains("av1_nvenc"),
            monitors: list_monitors().into_iter().map(|m| m.name).collect(),
        }
    }

    pub fn status(&self) -> RecordingStatus {
        let guard = self.active.lock().unwrap();
        let replay_active = self.replay_child.lock().unwrap().is_some();
        match guard.as_ref() {
            Some(rec) => RecordingStatus {
                recording: true,
                paused: rec.paused,
                replay_active,
                elapsed_ms: rec.started_at.elapsed().as_millis() as u64,
                active_project_id: Some(rec.project_id.clone()),
                source: Some(rec.source),
                fps: rec.fps,
                preset: rec.preset.clone(),
            },
            None => RecordingStatus {
                recording: false,
                paused: false,
                replay_active,
                elapsed_ms: 0,
                active_project_id: None,
                source: None,
                fps: 60,
                preset: "sharp".into(),
            },
        }
    }

    pub fn take_screenshot(&self, opts: ScreenshotOptions) -> Result<ScreenshotProject, String> {
        let media_dir = data_dir().join("media");
        fs::create_dir_all(&media_dir).map_err(|e| e.to_string())?;
        let id = new_id("shot");
        let img_path = media_dir.join(format!("{id}.png"));

        let mut cmd = Command::new("grim");
        let mut rect = Rect { x: 0, y: 0, width: 1920, height: 1080 };
        match opts.source {
            CaptureSource::Region => {
                let out = Command::new("slurp")
                    .output()
                    .map_err(|e| format!("slurp failed: {e}"))?;
                if !out.status.success() {
                    return Err("selection cancelled".into());
                }
                let geom = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if let Some(parsed) = parse_slurp_rect(&geom) {
                    rect = parsed;
                }
                cmd.args(["-g", &geom]);
            }
            CaptureSource::Window => {
                let win = active_window().ok_or_else(|| "no focused window found".to_string())?;
                rect = win.rect();
                cmd.args(["-g", &rect.to_slurp_geometry()]);
            }
            CaptureSource::Screen => {
                if let Some(disp) = opts.display.as_deref().filter(|s| !s.is_empty()) {
                    cmd.args(["-o", disp]);
                } else if let Some(mon) = focused_monitor() {
                    rect = Rect { x: mon.x, y: mon.y, width: mon.width, height: mon.height };
                    cmd.args(["-o", &mon.name]);
                }
            }
        }
        cmd.arg(&img_path);
        let status = cmd.status().map_err(|e| format!("grim failed: {e}"))?;
        if !status.success() {
            return Err("grim capture failed".into());
        }

        if opts.copy_raw {
            let _ = copy_png_to_clipboard(&img_path);
        }

        let (w, h) = read_png_dimensions(&img_path).unwrap_or((rect.width.max(1) as u32, rect.height.max(1) as u32));
        let proj = ScreenshotProject {
            id: id.clone(),
            title: format!("Capture {}", chrono::Local::now().format("%H:%M")),
            created_at: now_iso(),
            image_path: img_path.to_string_lossy().into_owned(),
            width: w,
            height: h,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle::default(),
            annotations: Vec::new(),
        };
        save_project(&projects_dir(), &ReaperProject::Screenshot(proj.clone()))
            .map_err(|e| e.to_string())?;
        Ok(proj)
    }

    pub fn start_recording(&self, opts: RecordStartOptions) -> Result<RecordingStatus, String> {
        let mut guard = self.active.lock().unwrap();
        if guard.is_some() {
            return Err("recording already active".into());
        }

        let media_dir = data_dir().join("media");
        fs::create_dir_all(&media_dir).map_err(|e| e.to_string())?;
        let id = new_id("vid");
        let video_path = media_dir.join(format!("{id}.mp4"));
        let telemetry_path = media_dir.join(format!("{id}.kcap.json"));

        let mon = focused_monitor();
        let mut capture_rect = mon
            .as_ref()
            .map(|m| Rect { x: m.x, y: m.y, width: m.width, height: m.height })
            .unwrap_or(Rect { x: 0, y: 0, width: 1920, height: 1080 });

        let window_arg = match opts.source {
            CaptureSource::Screen => opts
                .display
                .clone()
                .filter(|s| !s.is_empty())
                .or_else(|| mon.as_ref().map(|m| m.name.clone()))
                .unwrap_or_else(|| "focused".into()),
            CaptureSource::Window => {
                if let Some(w) = active_window() {
                    capture_rect = w.rect();
                }
                "focused".into()
            }
            CaptureSource::Region => {
                let out = Command::new("slurp")
                    .output()
                    .map_err(|e| format!("slurp failed: {e}"))?;
                if !out.status.success() {
                    return Err("selection cancelled".into());
                }
                let geom = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if let Some(r) = parse_slurp_rect(&geom) {
                    capture_rect = r;
                }
                "region".into()
            }
        };

        let mut args = build_gsr_args(&window_arg, &opts, &video_path, capture_rect);
        let child = Command::new("gpu-screen-recorder")
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("failed to start gpu-screen-recorder: {e}"))?;
        args.clear();

        let stop_flag = Arc::new(AtomicBool::new(false));
        let samples = Arc::new(Mutex::new(Vec::<CursorSample>::new()));
        let started_at = Instant::now();

        if opts.track_cursor {
            let stop_c = Arc::clone(&stop_flag);
            let samples_c = Arc::clone(&samples);
            let bounds = capture_rect;
            thread::spawn(move || {
                let t0 = Instant::now();
                let mut last_pos = None;
                let mut dwell_ticks: u32 = 0;
                while !stop_c.load(Ordering::Relaxed) {
                    if let Some((px, py)) = cursor_position() {
                        let nx = ((px - bounds.x as f64) / bounds.width.max(1) as f64).clamp(0.0, 1.0);
                        let ny = ((py - bounds.y as f64) / bounds.height.max(1) as f64).clamp(0.0, 1.0);
                        let moved = last_pos
                            .map(|(lx, ly): (f64, f64)| ((lx - nx).powi(2) + (ly - ny).powi(2)).sqrt() > 0.004)
                            .unwrap_or(true);
                        if moved {
                            dwell_ticks = 0;
                        } else {
                            dwell_ticks = dwell_ticks.saturating_add(1);
                        }
                        let synth_focus = dwell_ticks == 18;
                        last_pos = Some((nx, ny));
                        if let Ok(mut list) = samples_c.lock() {
                            list.push(CursorSample {
                                t_ms: t0.elapsed().as_millis() as u64,
                                x: nx,
                                y: ny,
                                clicked: synth_focus,
                                button: if synth_focus { Some("focus".into()) } else { None },
                            });
                        }
                    }
                    thread::sleep(Duration::from_millis(33));
                }
            });
        }

        *guard = Some(ActiveRecording {
            project_id: id,
            video_path,
            telemetry_path,
            child,
            started_at,
            paused: false,
            source: opts.source,
            fps: opts.fps,
            preset: opts.preset,
            width: capture_rect.width.max(1) as u32,
            height: capture_rect.height.max(1) as u32,
            auto_zoom: opts.auto_zoom,
            stop_telemetry: stop_flag,
            samples,
        });
        drop(guard);
        Ok(self.status())
    }

    pub fn stop_recording(&self) -> Result<VideoProject, String> {
        let mut rec = self
            .active
            .lock()
            .unwrap()
            .take()
            .ok_or_else(|| "no active recording".to_string())?;
        rec.stop_telemetry.store(true, Ordering::Relaxed);
        let pid = rec.child.id();
        let _ = Command::new("kill").args(["-INT", &pid.to_string()]).status();
        for _ in 0..40 {
            if let Ok(Some(_)) = rec.child.try_wait() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = rec.child.kill();
        let _ = rec.child.wait();

        let duration_ms = rec.started_at.elapsed().as_millis().max(500) as u64;
        let samples = rec.samples.lock().unwrap().clone();
        let sidecar = TelemetrySidecar {
            version: 1,
            width: rec.width,
            height: rec.height,
            fps: rec.fps,
            duration_ms,
            samples: samples.clone(),
            keystrokes: Vec::new(),
        };
        if let Ok(json) = serde_json::to_string_pretty(&sidecar) {
            let _ = fs::write(&rec.telemetry_path, json);
        }
        let zooms = if rec.auto_zoom {
            generate_auto_zooms(&samples, duration_ms, 1.65)
        } else {
            Vec::new()
        };

        let proj = VideoProject {
            id: rec.project_id,
            title: format!("Launch Take {}", chrono::Local::now().format("%H:%M")),
            created_at: now_iso(),
            video_path: rec.video_path.to_string_lossy().into_owned(),
            telemetry_path: Some(rec.telemetry_path.to_string_lossy().into_owned()),
            width: rec.width,
            height: rec.height,
            fps: rec.fps,
            duration_ms,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle::default(),
            trim: VideoTrimRange {
                start_ms: 0,
                end_ms: duration_ms,
                cuts: Vec::new(),
                speed: 1.0,
            },
            zooms,
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.15,
            telemetry: Some(sidecar),
        };
        save_project(&projects_dir(), &ReaperProject::Video(proj.clone()))
            .map_err(|e| e.to_string())?;
        Ok(proj)
    }

    pub fn toggle_pause(&self) -> Result<RecordingStatus, String> {
        let mut guard = self.active.lock().unwrap();
        let rec = guard.as_mut().ok_or_else(|| "no active recording".to_string())?;
        let pid = rec.child.id();
        let _ = Command::new("kill").args(["-USR2", &pid.to_string()]).status();
        rec.paused = !rec.paused;
        drop(guard);
        Ok(self.status())
    }
}

pub fn build_gsr_args(
    window_arg: &str,
    opts: &RecordStartOptions,
    out_path: &Path,
    rect: Rect,
) -> Vec<String> {
    let (codec, cr, quality) = match opts.preset.as_str() {
        "share" => ("h264", "limited", "very_high"),
        "showcase" => ("av1_10bit", "full", "ultra"),
        "hdr" => ("hevc_hdr", "full", "ultra"),
        _ => ("hevc_10bit", "full", "ultra"),
    };
    let mut args = vec![
        "-w".into(),
        window_arg.into(),
        "-f".into(),
        opts.fps.clamp(24, 120).to_string(),
        "-k".into(),
        codec.into(),
        "-q".into(),
        quality.into(),
        "-cr".into(),
        cr.into(),
        "-fm".into(),
        "vfr".into(),
        "-cursor".into(),
        if opts.track_cursor { "no".into() } else { "yes".into() },
    ];
    if window_arg == "region" {
        args.push("-region".into());
        args.push(format!("{}x{}+{}+{}", rect.width.max(2), rect.height.max(2), rect.x, rect.y));
    }
    if opts.audio == "system" || opts.audio == "both" {
        args.push("-a".into());
        args.push("default_output".into());
    }
    if opts.audio == "both" {
        args.push("-a".into());
        args.push("default_input".into());
    }
    args.push("-o".into());
    args.push(out_path.to_string_lossy().into_owned());
    args
}

pub fn parse_slurp_rect(raw: &str) -> Option<Rect> {
    let (pos, dim) = raw.trim().split_once(' ')?;
    let (xs, ys) = pos.split_once(',')?;
    let (ws, hs) = dim.split_once('x')?;
    Some(Rect {
        x: xs.parse().ok()?,
        y: ys.parse().ok()?,
        width: ws.parse().ok()?,
        height: hs.parse().ok()?,
    })
}

pub fn copy_png_to_clipboard(path: &Path) -> Result<(), String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    copy_png_bytes_to_clipboard(&bytes)
}

pub fn copy_png_bytes_to_clipboard(bytes: &[u8]) -> Result<(), String> {
    let mut child = Command::new("wl-copy")
        .args(["--type", "image/png"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("wl-copy failed: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(bytes).map_err(|e| e.to_string())?;
    }
    let st = child.wait().map_err(|e| e.to_string())?;
    if !st.success() {
        return Err("wl-copy exited non-zero".into());
    }
    Ok(())
}

pub fn read_png_dimensions(path: &Path) -> Option<(u32, u32)> {
    let bytes = fs::read(path).ok()?;
    if bytes.len() < 24 || &bytes[0..8] != b"\x89PNG\r\n\x1a\n" {
        return None;
    }
    let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Some((w, h))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_slurp_geometry_and_builds_gsr_args() {
        let r = parse_slurp_rect("120,240 1280x720").unwrap();
        assert_eq!(r, Rect { x: 120, y: 240, width: 1280, height: 720 });
        let opts = RecordStartOptions {
            source: CaptureSource::Region,
            fps: 60,
            audio: "both".into(),
            preset: "showcase".into(),
            display: None,
            track_cursor: true,
            auto_zoom: true,
        };
        let args = build_gsr_args("region", &opts, Path::new("/tmp/out.mp4"), r);
        assert!(args.contains(&"av1_10bit".to_string()));
        assert!(args.contains(&"1280x720+120+240".to_string()));
        assert!(args.contains(&"default_output".to_string()));
        assert!(args.contains(&"default_input".to_string()));
    }
}
