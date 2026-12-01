use crate::hypr::{
    active_window, cursor_position, find_window_by_address, focused_monitor, list_monitors,
    list_visible_windows, HyprClient, Rect,
};
use crate::project::{
    exports_dir, media_dir, new_id, now_iso, projects_dir, save_project, BackdropConfig,
    FrameStyle, ReaperProject, ScreenshotProject, VideoProject, VideoTrimRange, WebcamConfig,
};
use crate::telemetry::{generate_auto_zooms, CursorSample, TelemetrySidecar};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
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
    pub bridge_connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotOptions {
    pub source: CaptureSource,
    #[serde(default)]
    pub display: Option<String>,
    #[serde(default)]
    pub window_address: Option<String>,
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
    #[serde(default)]
    pub window_address: Option<String>,
    #[serde(default = "default_true")]
    pub track_cursor: bool,
    #[serde(default = "default_true")]
    pub auto_zoom: bool,
    #[serde(default)]
    pub webcam_enabled: bool,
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
    #[serde(default = "default_replay_secs")]
    pub seconds: u32,
    #[serde(default = "default_fps")]
    pub fps: u32,
    #[serde(default = "default_audio")]
    pub audio: String,
    #[serde(default = "default_preset")]
    pub preset: String,
    #[serde(default)]
    pub display: Option<String>,
}

fn default_replay_secs() -> u32 {
    60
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
    log_path: PathBuf,
    marker_path: PathBuf,
    child: Child,
    started_at: Instant,
    paused_at: Option<Instant>,
    paused_total_ms: Arc<AtomicU64>,
    paused_flag: Arc<AtomicBool>,
    source: CaptureSource,
    fps: u32,
    preset: String,
    width: u32,
    height: u32,
    logical_bounds: Rect,
    auto_zoom: bool,
    webcam_enabled: bool,
    stop_telemetry: Arc<AtomicBool>,
    samples: Arc<Mutex<Vec<CursorSample>>>,
}

impl Drop for ActiveRecording {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.marker_path);
    }
}

pub fn recording_marker_path() -> PathBuf {
    let base = std::env::var("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| crate::project::data_dir());
    let dir = base.join("reaper");
    let _ = fs::create_dir_all(&dir);
    dir.join("recording.active")
}

impl ActiveRecording {
    fn current_elapsed_ms(&self) -> u64 {
        let wall = self.started_at.elapsed().as_millis() as u64;
        let paused_done = self.paused_total_ms.load(Ordering::Relaxed);
        let paused_live = self
            .paused_at
            .map(|p| p.elapsed().as_millis() as u64)
            .unwrap_or(0);
        wall.saturating_sub(paused_done + paused_live)
    }
}

struct ActiveReplay {
    child: Child,
    output_dir: PathBuf,
}

pub struct RecorderController {
    starting: AtomicBool,
    active: Mutex<Option<ActiveRecording>>,
    replay: Mutex<Option<ActiveReplay>>,
}

impl Default for RecorderController {
    fn default() -> Self {
        Self::new()
    }
}

impl RecorderController {
    pub fn new() -> Self {
        Self {
            starting: AtomicBool::new(false),
            active: Mutex::new(None),
            replay: Mutex::new(None),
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
            bridge_connected: true,
        }
    }

    pub fn windows(&self) -> Vec<HyprClient> {
        list_visible_windows()
    }

    pub fn status(&self) -> RecordingStatus {
        let mut guard = self.active.lock().unwrap();
        if let Some(rec) = guard.as_mut() {
            if let Ok(Some(_)) = rec.child.try_wait() {
                rec.stop_telemetry.store(true, Ordering::Relaxed);
                *guard = None;
            }
        }
        let mut rguard = self.replay.lock().unwrap();
        if let Some(rp) = rguard.as_mut() {
            if let Ok(Some(_)) = rp.child.try_wait() {
                *rguard = None;
            }
        }
        let replay_active = rguard.is_some();
        match guard.as_ref() {
            Some(rec) => RecordingStatus {
                recording: true,
                paused: rec.paused_at.is_some(),
                replay_active,
                elapsed_ms: rec.current_elapsed_ms(),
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
        let mdir = media_dir();
        let id = new_id("shot");
        let img_path = mdir.join(format!("{id}.png"));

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
                let parsed = parse_slurp_rect(&geom)
                    .ok_or_else(|| "invalid selection geometry".to_string())?;
                rect = parsed;
                cmd.args(["-g", &geom]);
            }
            CaptureSource::Window => {
                let win = opts
                    .window_address
                    .as_deref()
                    .and_then(find_window_by_address)
                    .or_else(active_window)
                    .ok_or_else(|| "no target window found".to_string())?;
                rect = win.rect();
                cmd.args(["-g", &rect.to_slurp_geometry()]);
            }
            CaptureSource::Screen => {
                let mons = list_monitors();
                let target_mon = opts
                    .display
                    .as_deref()
                    .filter(|s| !s.is_empty())
                    .and_then(|name| mons.iter().find(|m| m.name == name).cloned())
                    .or_else(focused_monitor);
                if let Some(mon) = target_mon {
                    rect = mon.logical_rect();
                    cmd.args(["-o", &mon.name]);
                }
            }
        }
        cmd.arg(&img_path);
        let output = cmd.output().map_err(|e| format!("grim failed: {e}"))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "grim capture failed".into()
            } else {
                format!("grim capture failed: {err}")
            });
        }

        if opts.copy_raw {
            let _ = copy_png_to_clipboard(&img_path);
        }

        let (w, h) = read_png_dimensions(&img_path)
            .unwrap_or((rect.width.max(1) as u32, rect.height.max(1) as u32));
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
        if self.active.lock().unwrap().is_some() {
            return Err("recording already active".into());
        }
        if self
            .starting
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("recording start already in progress".into());
        }
        struct ResetGuard<'a>(&'a AtomicBool);
        impl Drop for ResetGuard<'_> {
            fn drop(&mut self) {
                self.0.store(false, Ordering::SeqCst);
            }
        }
        let _reset = ResetGuard(&self.starting);

        let mdir = media_dir();
        let id = new_id("vid");
        let video_path = mdir.join(format!("{id}.mp4"));
        let telemetry_path = mdir.join(format!("{id}.kcap.json"));
        let log_path = mdir.join(format!("{id}.gsr.log"));

        let mons = list_monitors();
        let selected_mon = opts
            .display
            .as_deref()
            .filter(|s| !s.is_empty())
            .and_then(|name| mons.iter().find(|m| m.name == name).cloned())
            .or_else(focused_monitor);

        let mut logical_bounds = selected_mon
            .as_ref()
            .map(|m| m.logical_rect())
            .unwrap_or(Rect { x: 0, y: 0, width: 1920, height: 1080 });
        let mut capture_dims = selected_mon
            .as_ref()
            .map(|m| (m.width.max(2) as u32, m.height.max(2) as u32))
            .unwrap_or((1920, 1080));

        let window_arg = match opts.source {
            CaptureSource::Screen => selected_mon
                .as_ref()
                .map(|m| m.name.clone())
                .ok_or_else(|| "no Hyprland monitor found".to_string())?,
            CaptureSource::Window => {
                let win = opts
                    .window_address
                    .as_deref()
                    .and_then(find_window_by_address)
                    .or_else(active_window)
                    .ok_or_else(|| "no target window found for capture".to_string())?;
                logical_bounds = win.rect();
                capture_dims = (logical_bounds.width.max(2) as u32, logical_bounds.height.max(2) as u32);
                "region".into()
            }
            CaptureSource::Region => {
                let out = Command::new("slurp")
                    .output()
                    .map_err(|e| format!("slurp failed: {e}"))?;
                if !out.status.success() {
                    return Err("selection cancelled".into());
                }
                let geom = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let r = parse_slurp_rect(&geom)
                    .ok_or_else(|| "invalid selection geometry".to_string())?;
                logical_bounds = r;
                capture_dims = (r.width.max(2) as u32, r.height.max(2) as u32);
                "region".into()
            }
        };

        let args = build_gsr_args(&window_arg, &opts, &video_path, logical_bounds);
        let stderr_file = File::create(&log_path)
            .map_err(|e| format!("cannot open recorder log: {e}"))?;
        let mut child = Command::new("gpu-screen-recorder")
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::from(stderr_file))
            .spawn()
            .map_err(|e| format!("failed to start gpu-screen-recorder: {e}"))?;

        thread::sleep(Duration::from_millis(420));
        if let Ok(Some(exit_st)) = child.try_wait() {
            let log_msg = fs::read_to_string(&log_path)
                .unwrap_or_default()
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("exited immediately")
                .to_string();
            let _ = fs::remove_file(&log_path);
            return Err(format!("gpu-screen-recorder failed ({exit_st}): {log_msg}"));
        }

        let stop_flag = Arc::new(AtomicBool::new(false));
        let paused_flag = Arc::new(AtomicBool::new(false));
        let paused_total_ms = Arc::new(AtomicU64::new(0));
        let samples = Arc::new(Mutex::new(Vec::<CursorSample>::new()));
        let started_at = Instant::now();

        if opts.track_cursor {
            let stop_c = Arc::clone(&stop_flag);
            let paused_c = Arc::clone(&paused_flag);
            let paused_tot_c = Arc::clone(&paused_total_ms);
            let samples_c = Arc::clone(&samples);
            let bounds = logical_bounds;
            thread::spawn(move || {
                let mut last_pos: Option<(f64, f64)> = None;
                let mut dwell_ticks: u32 = 0;
                while !stop_c.load(Ordering::Relaxed) {
                    if !paused_c.load(Ordering::Relaxed) {
                        if let Some((px, py)) = cursor_position() {
                            let nx = ((px - bounds.x as f64) / bounds.width.max(1) as f64)
                                .clamp(0.0, 1.0);
                            let ny = ((py - bounds.y as f64) / bounds.height.max(1) as f64)
                                .clamp(0.0, 1.0);
                            let moved = last_pos
                                .map(|(lx, ly)| ((lx - nx).powi(2) + (ly - ny).powi(2)).sqrt() > 0.004)
                                .unwrap_or(true);
                            if moved {
                                dwell_ticks = 0;
                            } else {
                                dwell_ticks = dwell_ticks.saturating_add(1);
                            }
                            let dwell_focus = dwell_ticks == 42;
                            last_pos = Some((nx, ny));
                            let t_ms = (started_at.elapsed().as_millis() as u64)
                                .saturating_sub(paused_tot_c.load(Ordering::Relaxed));
                            if let Ok(mut list) = samples_c.lock() {
                                list.push(CursorSample {
                                    t_ms,
                                    x: nx,
                                    y: ny,
                                    clicked: dwell_focus,
                                    button: if dwell_focus { Some("dwell".into()) } else { None },
                                });
                            }
                        }
                    }
                    thread::sleep(Duration::from_millis(16));
                }
            });
        }

        let mut guard = self.active.lock().unwrap();
        if guard.is_some() {
            stop_flag.store(true, Ordering::Relaxed);
            let _ = child.kill();
            let _ = child.wait();
            return Err("recording already active".into());
        }
        let marker_path = recording_marker_path();
        let _ = fs::write(&marker_path, format!("{}\n", id));
        *guard = Some(ActiveRecording {
            project_id: id,
            video_path,
            telemetry_path,
            log_path,
            marker_path,
            child,
            started_at,
            paused_at: None,
            paused_total_ms,
            paused_flag,
            source: opts.source,
            fps: opts.fps,
            preset: opts.preset,
            width: capture_dims.0,
            height: capture_dims.1,
            logical_bounds,
            auto_zoom: opts.auto_zoom,
            webcam_enabled: opts.webcam_enabled,
            stop_telemetry: stop_flag,
            samples,
        });
        drop(guard);
        Ok(self.status())
    }

    pub fn record_click(&self, button: Option<String>) -> Result<(), String> {
        let guard = self.active.lock().unwrap();
        let rec = guard.as_ref().ok_or_else(|| "no active recording".to_string())?;
        if rec.paused_at.is_some() {
            return Ok(());
        }
        let (px, py) = cursor_position().ok_or_else(|| "cannot read cursor position".to_string())?;
        let nx = ((px - rec.logical_bounds.x as f64) / rec.logical_bounds.width.max(1) as f64)
            .clamp(0.0, 1.0);
        let ny = ((py - rec.logical_bounds.y as f64) / rec.logical_bounds.height.max(1) as f64)
            .clamp(0.0, 1.0);
        let t_ms = rec.current_elapsed_ms();
        if let Ok(mut list) = rec.samples.lock() {
            list.push(CursorSample {
                t_ms,
                x: nx,
                y: ny,
                clicked: true,
                button: Some(button.unwrap_or_else(|| "left".into())),
            });
        }
        Ok(())
    }

    pub fn stop_recording(&self) -> Result<VideoProject, String> {
        let mut rec = self
            .active
            .lock()
            .unwrap()
            .take()
            .ok_or_else(|| "no active recording".to_string())?;
        rec.stop_telemetry.store(true, Ordering::Relaxed);
        let elapsed_ms = rec.current_elapsed_ms();
        let pid = rec.child.id();
        let _ = Command::new("kill").args(["-INT", &pid.to_string()]).status();
        let mut exited = false;
        for _ in 0..50 {
            if let Ok(Some(_)) = rec.child.try_wait() {
                exited = true;
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        if !exited {
            let _ = rec.child.kill();
            let _ = rec.child.wait();
        }

        if !rec.video_path.exists()
            || fs::metadata(&rec.video_path).map(|m| m.len()).unwrap_or(0) == 0
        {
            let log_tail = fs::read_to_string(&rec.log_path).unwrap_or_default();
            let _ = fs::remove_file(&rec.log_path);
            let reason = log_tail
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("recorder produced no saved file");
            return Err(format!("recording failed: {reason}"));
        }
        let _ = fs::remove_file(&rec.log_path);

        let (probed_w, probed_h, probed_ms) = probe_video_metadata(&rec.video_path)
            .unwrap_or((rec.width, rec.height, elapsed_ms.max(500)));
        let duration_ms = probed_ms.max(500);

        let proxy_path = generate_preview_proxy(&rec.video_path, &rec.project_id);

        let mut samples = rec.samples.lock().unwrap().clone();
        let has_real_clicks = samples
            .iter()
            .any(|s| s.clicked && s.button.as_deref() != Some("dwell"));
        if has_real_clicks {
            for s in &mut samples {
                if s.button.as_deref() == Some("dwell") {
                    s.clicked = false;
                    s.button = None;
                }
            }
        }
        samples.sort_by_key(|s| s.t_ms);

        let sidecar = TelemetrySidecar {
            version: 1,
            width: probed_w,
            height: probed_h,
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

        let mut webcam = WebcamConfig::default();
        webcam.enabled = rec.webcam_enabled;

        let proj = VideoProject {
            id: rec.project_id.clone(),
            title: format!("Launch Take {}", chrono::Local::now().format("%H:%M")),
            created_at: now_iso(),
            video_path: rec.video_path.to_string_lossy().into_owned(),
            proxy_path: proxy_path.map(|p| p.to_string_lossy().into_owned()),
            webcam_path: None,
            telemetry_path: Some(rec.telemetry_path.to_string_lossy().into_owned()),
            width: probed_w,
            height: probed_h,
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
            chapters: Vec::new(),
            transition: "cut".into(),
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.15,
            webcam,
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
        let st = Command::new("kill")
            .args(["-USR2", &pid.to_string()])
            .status()
            .map_err(|e| format!("failed to signal pause: {e}"))?;
        if !st.success() {
            return Err("recorder process is no longer running".into());
        }
        if let Some(p_at) = rec.paused_at.take() {
            let delta = p_at.elapsed().as_millis() as u64;
            rec.paused_total_ms.fetch_add(delta, Ordering::Relaxed);
            rec.paused_flag.store(false, Ordering::Relaxed);
        } else {
            rec.paused_at = Some(Instant::now());
            rec.paused_flag.store(true, Ordering::Relaxed);
        }
        drop(guard);
        Ok(self.status())
    }

    pub fn start_replay(&self, opts: ReplayOptions) -> Result<RecordingStatus, String> {
        let mut guard = self.replay.lock().unwrap();
        if guard.is_some() {
            return Err("replay buffer already running".into());
        }
        let target_mon = opts
            .display
            .clone()
            .filter(|s| !s.is_empty())
            .or_else(|| focused_monitor().map(|m| m.name))
            .ok_or_else(|| "no Hyprland monitor found for replay".to_string())?;
        let rdir = exports_dir().join("Replays");
        fs::create_dir_all(&rdir).map_err(|e| e.to_string())?;
        let secs = opts.seconds.clamp(10, 600);
        let mut args = vec![
            "-w".into(),
            target_mon,
            "-f".into(),
            opts.fps.clamp(30, 120).to_string(),
            "-r".into(),
            secs.to_string(),
            "-replay-storage".into(),
            "ram".into(),
            "-bm".into(),
            "qp".into(),
            "-q".into(),
            "very_high".into(),
            "-cr".into(),
            "full".into(),
            "-fm".into(),
            "vfr".into(),
            "-c".into(),
            "mp4".into(),
        ];
        if let Some(a) = audio_flag_value(&opts.audio) {
            args.push("-a".into());
            args.push(a);
        }
        args.push("-o".into());
        args.push(rdir.to_string_lossy().into_owned());

        let mut child = Command::new("gpu-screen-recorder")
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("failed to start replay buffer: {e}"))?;

        thread::sleep(Duration::from_millis(350));
        if let Ok(Some(st)) = child.try_wait() {
            return Err(format!("replay buffer exited immediately ({st})"));
        }
        *guard = Some(ActiveReplay { child, output_dir: rdir });
        drop(guard);
        Ok(self.status())
    }

    pub fn save_replay(&self) -> Result<String, String> {
        let guard = self.replay.lock().unwrap();
        let rp = guard.as_ref().ok_or_else(|| "replay buffer is not running".to_string())?;
        let pid = rp.child.id();
        let st = Command::new("kill")
            .args(["-USR1", &pid.to_string()])
            .status()
            .map_err(|e| format!("failed to trigger replay save: {e}"))?;
        if !st.success() {
            return Err("replay process did not accept save signal".into());
        }
        Ok(rp.output_dir.to_string_lossy().into_owned())
    }

    pub fn stop_replay(&self) -> Result<RecordingStatus, String> {
        let mut guard = self.replay.lock().unwrap();
        if let Some(mut rp) = guard.take() {
            let pid = rp.child.id();
            let _ = Command::new("kill").args(["-INT", &pid.to_string()]).status();
            for _ in 0..30 {
                if let Ok(Some(_)) = rp.child.try_wait() {
                    break;
                }
                thread::sleep(Duration::from_millis(100));
            }
            let _ = rp.child.kill();
            let _ = rp.child.wait();
        }
        drop(guard);
        Ok(self.status())
    }
}

pub fn audio_flag_value(audio: &str) -> Option<String> {
    match audio {
        "system" => Some("default_output".into()),
        "mic" => Some("default_input".into()),
        "both" => Some("default_output|default_input".into()),
        _ => None,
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
        args.push(format!(
            "{}x{}+{}+{}",
            rect.width.max(2),
            rect.height.max(2),
            rect.x,
            rect.y
        ));
    }
    if let Some(a) = audio_flag_value(&opts.audio) {
        args.push("-a".into());
        args.push(a);
    }
    args.push("-o".into());
    args.push(out_path.to_string_lossy().into_owned());
    args
}

fn probe_video_metadata(path: &Path) -> Option<(u32, u32, u64)> {
    let out = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
        ])
        .arg(path)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    let w = v["streams"][0]["width"].as_u64()? as u32;
    let h = v["streams"][0]["height"].as_u64()? as u32;
    let dur_s = v["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);
    Some((w.max(2), h.max(2), (dur_s * 1000.0).round() as u64))
}

fn generate_preview_proxy(video_path: &Path, project_id: &str) -> Option<PathBuf> {
    let proxy_path = media_dir().join(format!("{project_id}.proxy.mp4"));
    let nvenc_ok = Command::new("ffmpeg")
        .args([
            "-y",
            "-loglevel",
            "error",
            "-i",
        ])
        .arg(video_path)
        .args([
            "-vf",
            "scale=-2:min(ih\\,1080),format=yuv420p",
            "-c:v",
            "h264_nvenc",
            "-preset",
            "p1",
            "-cq",
            "23",
            "-g",
            "30",
            "-movflags",
            "+faststart",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
        ])
        .arg(&proxy_path)
        .status()
        .is_ok_and(|s| s.success());
    if nvenc_ok && proxy_path.exists() {
        return Some(proxy_path);
    }
    let sw_ok = Command::new("ffmpeg")
        .args([
            "-y",
            "-loglevel",
            "error",
            "-i",
        ])
        .arg(video_path)
        .args([
            "-vf",
            "scale=-2:min(ih\\,1080),format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "23",
            "-g",
            "30",
            "-movflags",
            "+faststart",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
        ])
        .arg(&proxy_path)
        .status()
        .is_ok_and(|s| s.success());
    if sw_ok && proxy_path.exists() {
        Some(proxy_path)
    } else {
        None
    }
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
    fn parses_slurp_geometry_and_builds_merged_audio_gsr_args() {
        let r = parse_slurp_rect("120,240 1280x720").unwrap();
        assert_eq!(r, Rect { x: 120, y: 240, width: 1280, height: 720 });
        let opts = RecordStartOptions {
            source: CaptureSource::Region,
            fps: 60,
            audio: "both".into(),
            preset: "showcase".into(),
            display: None,
            window_address: None,
            track_cursor: true,
            auto_zoom: true,
            webcam_enabled: false,
        };
        let args = build_gsr_args("region", &opts, Path::new("/tmp/out.mp4"), r);
        assert!(args.contains(&"av1_10bit".to_string()));
        assert!(args.contains(&"1280x720+120+240".to_string()));
        assert!(args.contains(&"default_output|default_input".to_string()));
        assert_eq!(args.iter().filter(|a| *a == "-a").count(), 1);
    }
}
