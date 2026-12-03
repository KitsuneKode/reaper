use crate::format::{self, LayoutInput, Rect};
use crate::project::{exports_dir, BackdropConfig, VideoProject};
use crate::telemetry::{TelemetrySidecar, ZoomKeyframe};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

pub const EXPORT_CANCELLED: &str = "Export cancelled";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportPreset {
    Share,
    Sharp,
    Showcase,
    Gif,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportOptions {
    pub preset: ExportPreset,
    #[serde(default = "default_fps")]
    pub fps: u32,
    #[serde(default)]
    pub max_height: Option<u32>,
    #[serde(default)]
    pub max_size_mb: Option<f64>,
    #[serde(default)]
    pub output_name: Option<String>,
    /// Canvas height for fixed aspects (1440 and 2160 for long-form YouTube).
    #[serde(default)]
    pub canvas_height: Option<u32>,
    /// Target video bitrate in bits per second when no size limit applies.
    #[serde(default)]
    pub video_bitrate: Option<u32>,
    /// Overrides the project's "Shot on REAPER" choice for this export.
    #[serde(default)]
    pub watermark: Option<bool>,
}

impl ExportOptions {
    /// The project as the renderers see it for this export: the mark resolved.
    pub fn resolve(&self, project: &VideoProject) -> VideoProject {
        let mut resolved = project.clone();
        resolved.watermark = Some(self.watermark.or(project.watermark).unwrap_or(true));
        resolved
    }

    fn layout(&self, project: &VideoProject) -> format::Layout {
        let fixed = format::base_canvas(&project.frame.aspect).is_some();
        format::export_layout(
            &LayoutInput::of(project),
            if fixed {
                self.canvas_height
            } else {
                self.max_height
            },
        )
    }
}

fn default_fps() -> u32 {
    60
}

fn export_size_limit_bytes(max_size_mb: f64) -> Result<f64, String> {
    let limit_bytes = max_size_mb * 1_000_000.0;
    if !limit_bytes.is_finite() || limit_bytes <= 0.0 {
        return Err("maximum export size must be a positive, finite number of MB".into());
    }
    Ok(limit_bytes)
}

pub fn video_bitrate_budget(
    max_size_mb: f64,
    duration_s: f64,
    audio_bps: u32,
) -> Result<u32, String> {
    let limit_bytes = export_size_limit_bytes(max_size_mb)?;
    if !duration_s.is_finite() || duration_s <= 0.0 {
        return Err("cannot calculate a bitrate for an empty or invalid export duration".into());
    }
    let budget = ((limit_bytes * 8.0 / duration_s) - f64::from(audio_bps)) * 0.90;
    Ok(budget.clamp(350_000.0, 100_000_000.0) as u32)
}

pub fn video_bitrate_args(bps: u32) -> [String; 6] {
    [
        "-b:v".into(),
        bps.to_string(),
        "-maxrate".into(),
        bps.to_string(),
        "-bufsize".into(),
        bps.saturating_mul(2).to_string(),
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportResult {
    pub output_path: String,
    pub size_bytes: u64,
    pub preset: ExportPreset,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExportProgress {
    pub frame: u64,
    pub total_frames: u64,
    pub percent: f64,
    pub elapsed_ms: u64,
    pub eta_ms: Option<u64>,
    pub stage: String,
    pub bytes: u64,
}

pub struct ExportAssets {
    pub dir: PathBuf,
    pub backdrop_ppm: PathBuf,
    pub frame_mask_pgm: PathBuf,
    pub webcam_mask_pgm: Option<PathBuf>,
    pub out_w: u32,
    pub out_h: u32,
    pub frame_x: u32,
    pub frame_y: u32,
    pub frame_w: u32,
    pub frame_h: u32,
    pub pad: u32,
    pub webcam_rect: Rect,
    /// The recording scaled so the follow crop is exactly the frame, and the per-frame
    /// crop offsets `sendcmd` feeds the `crop@follow` filter.
    pub follow: Option<FollowCrop>,
    pub watermark: Option<(PathBuf, Rect)>,
}

pub struct FollowCrop {
    pub full_w: u32,
    pub full_h: u32,
    pub commands: PathBuf,
    pub first: (u32, u32),
}

impl Drop for ExportAssets {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn parse_hex_rgb(hex: &str, fallback: [u8; 3]) -> [u8; 3] {
    let s = hex.trim().trim_start_matches('#');
    if s.len() != 6 {
        return fallback;
    }
    let Ok(r) = u8::from_str_radix(&s[0..2], 16) else {
        return fallback;
    };
    let Ok(g) = u8::from_str_radix(&s[2..4], 16) else {
        return fallback;
    };
    let Ok(b) = u8::from_str_radix(&s[4..6], 16) else {
        return fallback;
    };
    [r, g, b]
}

fn lerp_rgb(a: [u8; 3], b: [u8; 3], t: f64) -> [u8; 3] {
    let u = t.clamp(0.0, 1.0);
    [
        (a[0] as f64 + (b[0] as f64 - a[0] as f64) * u).round() as u8,
        (a[1] as f64 + (b[1] as f64 - a[1] as f64) * u).round() as u8,
        (a[2] as f64 + (b[2] as f64 - a[2] as f64) * u).round() as u8,
    ]
}

fn sdf_rounded_box(px: f64, py: f64, bx: f64, by: f64, r: f64) -> f64 {
    let qx = px.abs() - (bx - r);
    let qy = py.abs() - (by - r);
    let out = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    let inside = qx.max(qy).min(0.0);
    out + inside - r
}

#[allow(clippy::too_many_arguments)]
fn write_backdrop_ppm(
    path: &Path,
    out_w: u32,
    out_h: u32,
    frame: Rect,
    pixel_scale: f64,
    radius: f64,
    shadow: f64,
    bg: &BackdropConfig,
) -> Result<(), String> {
    let (frame_w, frame_h) = (frame.w, frame.h);
    let ca = parse_hex_rgb(&bg.color_a, [15, 23, 42]);
    let cb = parse_hex_rgb(&bg.color_b, [29, 78, 216]);
    let cc = parse_hex_rgb(&bg.color_c, [124, 58, 237]);
    let rad = (bg.angle - 90.0).to_radians();
    let dx = rad.cos();
    let dy = rad.sin();

    let header = format!("P6\n{out_w} {out_h}\n255\n");
    let mut buf = Vec::with_capacity(header.len() + (out_w * out_h * 3) as usize);
    buf.extend_from_slice(header.as_bytes());

    let cx = frame.x + frame_w * 0.5;
    let cy = frame.y + frame_h * 0.5 + shadow * 18.0 * pixel_scale;
    let half_w = frame_w * 0.5;
    let half_h = frame_h * 0.5;
    let blur = (shadow * 42.0 * pixel_scale).max(1.0);
    let inset = frame.x > 0.0 || frame.y > 0.0;
    let max_alpha = (shadow * 0.62).clamp(0.0, 0.85);
    let r = radius.clamp(0.0, half_w.min(half_h));

    for y in 0..out_h {
        let ny = (y as f64 / out_h.max(1) as f64) - 0.5;
        for x in 0..out_w {
            let nx = (x as f64 / out_w.max(1) as f64) - 0.5;
            let mut rgb = if bg.kind == "solid" {
                ca
            } else {
                let t = ((nx * dx + ny * dy) + 0.5).clamp(0.0, 1.0);
                if t < 0.52 {
                    lerp_rgb(ca, cb, t / 0.52)
                } else {
                    lerp_rgb(cb, cc, (t - 0.52) / 0.48)
                }
            };
            if max_alpha > 0.01 && inset {
                let d = sdf_rounded_box(x as f64 - cx, y as f64 - cy, half_w, half_h, r);
                if d < blur * 2.2 {
                    let s_alpha = if d <= 0.0 {
                        max_alpha
                    } else {
                        max_alpha * (-((d / blur).powi(2)) * 1.4).exp()
                    };
                    let inv = 1.0 - s_alpha;
                    rgb = [
                        (rgb[0] as f64 * inv) as u8,
                        (rgb[1] as f64 * inv) as u8,
                        (rgb[2] as f64 * inv) as u8,
                    ];
                }
            }
            buf.extend_from_slice(&rgb);
        }
    }
    fs::write(path, buf).map_err(|e| format!("failed to write backdrop: {e}"))
}

fn write_rounded_mask_pgm(
    path: &Path,
    w: u32,
    h: u32,
    radius: f64,
    shape: &str,
) -> Result<(), String> {
    let header = format!("P5\n{w} {h}\n255\n");
    let mut buf = Vec::with_capacity(header.len() + (w * h) as usize);
    buf.extend_from_slice(header.as_bytes());
    let hw = w as f64 * 0.5;
    let hh = h as f64 * 0.5;
    let r = match shape {
        "circle" => hw.min(hh),
        "squircle" => hw.min(hh) * 0.56,
        _ => radius.clamp(0.0, hw.min(hh)),
    };
    for y in 0..h {
        let py = y as f64 + 0.5 - hh;
        for x in 0..w {
            let px = x as f64 + 0.5 - hw;
            let d = sdf_rounded_box(px, py, hw, hh, r);
            let alpha = (0.5 - d).clamp(0.0, 1.0);
            buf.push((alpha * 255.0).round() as u8);
        }
    }
    fs::write(path, buf).map_err(|e| format!("failed to write alpha mask: {e}"))
}

pub fn kept_segments(start_ms: u64, end_ms: u64, cuts: &[[u64; 2]]) -> Vec<(f64, f64)> {
    let mut segs = vec![(start_ms, end_ms.max(start_ms + 250))];
    for &[c0, c1] in cuts {
        if c1 <= c0 {
            continue;
        }
        let mut next = Vec::new();
        for (a, b) in segs {
            if c1 <= a || c0 >= b {
                next.push((a, b));
            } else {
                if c0 > a {
                    next.push((a, c0));
                }
                if c1 < b {
                    next.push((c1, b));
                }
            }
        }
        segs = next;
    }
    segs.into_iter()
        .filter(|(a, b)| b > a)
        .map(|(a, b)| (a as f64 / 1000.0, b as f64 / 1000.0))
        .collect()
}

pub fn build_atempo_chain(speed: f64) -> String {
    let mut rem = speed.clamp(0.5, 4.0);
    let mut parts = Vec::new();
    while rem > 2.001 {
        parts.push("atempo=2.0".to_string());
        rem /= 2.0;
    }
    while rem < 0.499 {
        parts.push("atempo=0.5".to_string());
        rem /= 0.5;
    }
    parts.push(format!("atempo={rem:.4}"));
    parts.join(",")
}

pub fn map_source_s_to_output_s(src_s: f64, segments: &[(f64, f64)], speed: f64) -> Option<f64> {
    let mut acc = 0.0;
    for &(a, b) in segments {
        if src_s < a {
            return Some(acc / speed);
        }
        if src_s <= b {
            return Some((acc + (src_s - a)) / speed);
        }
        acc += b - a;
    }
    None
}

pub fn build_zoom_expressions(
    zooms: &[ZoomKeyframe],
    segments: &[(f64, f64)],
    speed: f64,
) -> Option<(String, String, String)> {
    if zooms.is_empty() || segments.is_empty() {
        return None;
    }
    let total_out_s: f64 = segments.iter().map(|(a, b)| (b - a).max(0.0)).sum::<f64>() / speed;
    let mut z_expr = "1".to_string();
    let mut cx_expr = "0.5".to_string();
    let mut cy_expr = "0.5".to_string();
    let mut added = 0usize;

    for z in zooms.iter().take(16) {
        let raw_s = z.start_ms as f64 / 1000.0;
        let raw_e = z.end_ms as f64 / 1000.0;
        let s = map_source_s_to_output_s(raw_s, segments, speed).unwrap_or(total_out_s);
        let e = map_source_s_to_output_s(raw_e, segments, speed).unwrap_or(total_out_s);
        if e <= s + 0.1 {
            continue;
        }
        added += 1;
        let ramp = ((e - s) * 0.32).min(0.48 / speed).max(0.08);
        let scale = z.scale.clamp(1.05, 2.8);
        let tx = z.target_x.clamp(0.05, 0.95);
        let ty = z.target_y.clamp(0.05, 0.95);

        let w = format!(
            "if(lt(t,{s:.3}),0,if(gt(t,{e:.3}),0,if(lt(t,{sr:.3}),(t-{s:.3})/{ramp:.3},if(gt(t,{er:.3}),({e:.3}-t)/{ramp:.3},1))))",
            s = s,
            e = e,
            sr = s + ramp,
            er = e - ramp,
            ramp = ramp
        );
        let cand_z = format!("(1+{dz:.4}*({w}))", dz = scale - 1.0, w = w);
        z_expr = format!("max({z_expr},{cand_z})");
        cx_expr = format!(
            "if(between(t,{s:.3},{e:.3}),0.5+({dx:.4})*({w}),{cx_expr})",
            dx = tx - 0.5
        );
        cy_expr = format!(
            "if(between(t,{s:.3},{e:.3}),0.5+({dy:.4})*({w}),{cy_expr})",
            dy = ty - 0.5
        );
    }
    if added == 0 {
        None
    } else {
        Some((z_expr, cx_expr, cy_expr))
    }
}

fn telemetry_of(project: &VideoProject) -> Option<TelemetrySidecar> {
    if let Some(t) = &project.telemetry {
        return Some(t.clone());
    }
    let path = crate::project::owned_media_path(project.telemetry_path.as_deref()?)?;
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

fn scene_zooms(zooms: &[ZoomKeyframe]) -> Vec<reaper_scene::SceneZoom> {
    zooms
        .iter()
        .map(|z| reaper_scene::SceneZoom {
            id: z.id.clone(),
            start_ms: z.start_ms,
            end_ms: z.end_ms,
            target_x: z.target_x,
            target_y: z.target_y,
            scale: z.scale,
            easing: format!("{:?}", z.easing).to_lowercase(),
        })
        .collect()
}

/// Output time (after cuts and speed) back to source seconds, the inverse of
/// [`map_source_s_to_output_s`].
pub fn map_output_s_to_source_s(out_s: f64, segments: &[(f64, f64)], speed: f64) -> f64 {
    let mut kept = out_s.max(0.0) * speed;
    for &(a, b) in segments {
        let len = (b - a).max(0.0);
        if kept <= len {
            return a + kept;
        }
        kept -= len;
    }
    segments.last().map_or(0.0, |&(_, b)| b)
}

/// Per-frame offsets of the follow crop, as `sendcmd` lines for `crop@follow`. The same
/// [`reaper_scene::ReframeTrack`] drives the preview and the GPU export.
#[allow(clippy::too_many_arguments)]
fn write_follow_commands(
    path: &Path,
    project: &VideoProject,
    view: (f64, f64),
    full: (u32, u32),
    frame: (u32, u32),
    fps: u32,
    out_duration_s: f64,
) -> Result<(u32, u32), String> {
    let samples: Vec<reaper_scene::SceneCursorSample> = telemetry_of(project)
        .map(|t| {
            t.samples
                .iter()
                .map(|s| reaper_scene::SceneCursorSample {
                    t_ms: s.t_ms,
                    x: s.x,
                    y: s.y,
                    clicked: s.clicked && s.button.as_deref() != Some("dwell"),
                    shape: s.shape.clone(),
                })
                .collect()
        })
        .unwrap_or_default();
    let cursor = reaper_scene::CursorTrack::new(samples);
    let track = reaper_scene::ReframeTrack::build(
        project.trim.start_ms,
        project.trim.end_ms,
        &scene_zooms(&project.zooms),
        cursor.samples(),
        view,
    );
    let segments = kept_segments(
        project.trim.start_ms,
        project.trim.end_ms,
        &project.trim.cuts,
    );
    let speed = project.trim.speed.clamp(0.5, 4.0);
    let offset = |t_ms: f64| {
        let [u0, v0, _, _] = track.view_rect(t_ms, view);
        let x = (u0 * f64::from(full.0))
            .round()
            .clamp(0.0, f64::from(full.0 - frame.0));
        let y = (v0 * f64::from(full.1))
            .round()
            .clamp(0.0, f64::from(full.1 - frame.1));
        (x as u32, y as u32)
    };
    let frames = (out_duration_s * f64::from(fps)).ceil() as u64 + 1;
    let mut text = String::new();
    let mut last = None;
    let mut first = (0, 0);
    for n in 0..frames {
        let t = n as f64 / f64::from(fps);
        let src_ms = map_output_s_to_source_s(t, &segments, speed) * 1000.0;
        let xy = offset(src_ms);
        if n == 0 {
            first = xy;
        }
        if last != Some(xy) {
            text.push_str(&format!(
                "{t:.6} crop@follow x {}, crop@follow y {};\n",
                xy.0, xy.1
            ));
            last = Some(xy);
        }
    }
    fs::write(path, text).map_err(|e| format!("failed to write reframe commands: {e}"))?;
    Ok(first)
}

pub fn prepare_export_assets(
    project: &VideoProject,
    opts: &ExportOptions,
) -> Result<ExportAssets, String> {
    let dir = std::env::temp_dir().join(format!("reaper-exp-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&dir).map_err(|e| format!("failed to create export tmpdir: {e}"))?;

    let layout = opts.layout(project);
    let (out_w, out_h) = (layout.out_w, layout.out_h);
    let frame_w = layout.frame.w as u32;
    let frame_h = layout.frame.h as u32;

    let backdrop_ppm = dir.join("backdrop.ppm");
    let frame_mask_pgm = dir.join("frame_mask.pgm");
    let radius = project.frame.radius * layout.scale;

    write_backdrop_ppm(
        &backdrop_ppm,
        out_w,
        out_h,
        layout.frame,
        layout.scale,
        radius,
        project.frame.shadow,
        &project.backdrop,
    )?;
    write_rounded_mask_pgm(&frame_mask_pgm, frame_w, frame_h, radius, "rounded")?;

    let webcam = &project.webcam;
    let (webcam_rect, webcam_radius, webcam_shape) = match layout.camera {
        Some(panel) => (panel, radius, "rounded"),
        None => {
            let r =
                format::bubble_rect(f64::from(out_w), f64::from(out_h), layout.safe, webcam, 1.0);
            let w = to_even_px(r.w);
            (
                Rect {
                    x: r.x.round(),
                    y: r.y.round(),
                    w,
                    h: w,
                },
                w * 0.14,
                webcam.shape.as_str(),
            )
        }
    };
    let webcam_mask_pgm = if webcam.enabled
        && project
            .webcam_path
            .as_deref()
            .is_some_and(|p| Path::new(p).exists())
    {
        let p = dir.join("webcam_mask.pgm");
        write_rounded_mask_pgm(
            &p,
            webcam_rect.w as u32,
            webcam_rect.h as u32,
            webcam_radius,
            webcam_shape,
        )?;
        Some(p)
    } else {
        None
    };

    let follow = if layout.view.0 < 1.0 - 1e-9 || layout.view.1 < 1.0 - 1e-9 {
        let full_w = to_even_px(f64::from(frame_w) / layout.view.0).max(f64::from(frame_w)) as u32;
        let full_h = to_even_px(f64::from(frame_h) / layout.view.1).max(f64::from(frame_h)) as u32;
        let commands = dir.join("follow.cmd");
        let segments = kept_segments(
            project.trim.start_ms,
            project.trim.end_ms,
            &project.trim.cuts,
        );
        let kept_s: f64 = segments.iter().map(|(a, b)| (b - a).max(0.05)).sum();
        let out_duration_s = (kept_s.max(0.1) / project.trim.speed.clamp(0.5, 4.0)).max(0.1);
        let first = write_follow_commands(
            &commands,
            project,
            layout.view,
            (full_w, full_h),
            (frame_w, frame_h),
            target_fps(opts),
            out_duration_s,
        )?;
        Some(FollowCrop {
            full_w,
            full_h,
            commands,
            first,
        })
    } else {
        None
    };

    let watermark = if opts.watermark.or(project.watermark).unwrap_or(true) {
        let png = dir.join("watermark.png");
        fs::write(&png, format::WATERMARK_PNG)
            .map_err(|e| format!("failed to write watermark: {e}"))?;
        Some((
            png,
            format::mark_rect(
                f64::from(out_w),
                f64::from(out_h),
                layout.safe,
                &project.webcam,
            ),
        ))
    } else {
        None
    };

    Ok(ExportAssets {
        dir,
        backdrop_ppm,
        frame_mask_pgm,
        webcam_mask_pgm,
        out_w,
        out_h,
        frame_x: layout.frame.x as u32,
        frame_y: layout.frame.y as u32,
        frame_w,
        frame_h,
        pad: layout.pad as u32,
        webcam_rect,
        follow,
        watermark,
    })
}

fn to_even_px(v: f64) -> f64 {
    ((v / 2.0).round() * 2.0).max(2.0)
}

fn target_fps(opts: &ExportOptions) -> u32 {
    match opts.preset {
        ExportPreset::Gif => opts.fps.clamp(10, 20),
        _ => opts.fps.clamp(15, 120),
    }
}

pub fn build_nvenc_export_args(
    project: &VideoProject,
    opts: &ExportOptions,
    out_path: &Path,
    assets: &ExportAssets,
    has_audio: bool,
) -> Result<Vec<String>, String> {
    build_export_args_with_encoder(project, opts, out_path, assets, has_audio, None, false)
}

fn build_export_args_with_encoder(
    project: &VideoProject,
    opts: &ExportOptions,
    out_path: &Path,
    assets: &ExportAssets,
    has_audio: bool,
    mixed_audio: Option<&Path>,
    software_fallback: bool,
) -> Result<Vec<String>, String> {
    let segments = kept_segments(
        project.trim.start_ms,
        project.trim.end_ms,
        &project.trim.cuts,
    );
    if segments.is_empty() {
        return Err("all footage is cut; nothing left to export".into());
    }
    let multi_seg = segments.len() > 1;
    let single_start_s = segments[0].0;
    let single_dur_s = (segments[0].1 - segments[0].0).max(0.05);
    let kept_dur_s: f64 = segments.iter().map(|(a, b)| (b - a).max(0.05)).sum();
    let duration_s = kept_dur_s.max(0.1);
    let speed = project.trim.speed.clamp(0.5, 4.0);
    let target_fps = target_fps(opts);

    let out_duration_s = (duration_s / speed).max(0.1);
    let mut args = vec![
        "-y".into(),
        "-loop".into(),
        "1".into(),
        "-framerate".into(),
        target_fps.to_string(),
        "-t".into(),
        format!("{out_duration_s:.3}"),
        "-i".into(),
        assets.backdrop_ppm.to_string_lossy().into_owned(),
    ];
    if !multi_seg {
        args.extend([
            "-ss".into(),
            format!("{single_start_s:.3}"),
            "-t".into(),
            format!("{single_dur_s:.3}"),
        ]);
    }
    args.extend([
        "-i".into(),
        project.video_path.clone(),
        "-i".into(),
        assets.frame_mask_pgm.to_string_lossy().into_owned(),
    ]);

    let webcam_pair = project
        .webcam_path
        .as_ref()
        .zip(assets.webcam_mask_pgm.as_ref());
    let has_webcam = webcam_pair.is_some();
    if let Some((webcam_path, mask_pgm)) = webcam_pair {
        if !multi_seg {
            args.extend([
                "-ss".into(),
                format!("{single_start_s:.3}"),
                "-t".into(),
                format!("{single_dur_s:.3}"),
            ]);
        }
        args.extend([
            "-i".into(),
            webcam_path.clone(),
            "-i".into(),
            mask_pgm.to_string_lossy().into_owned(),
        ]);
    }

    if let Some(path) = mixed_audio {
        args.extend(["-i".into(), path.to_string_lossy().into_owned()]);
    }
    let watermark_input = 3 + 2 * usize::from(has_webcam) + usize::from(mixed_audio.is_some());
    if let Some((png, _)) = &assets.watermark {
        args.extend(["-i".into(), png.to_string_lossy().into_owned()]);
    }

    let mut fc = Vec::new();
    let v_src_label = if multi_seg {
        let mut concat_in = String::new();
        for (i, (a, b)) in segments.iter().enumerate() {
            fc.push(format!(
                "[1:v]fps={target_fps},trim=start={a:.3}:end={b:.3},setpts=PTS-STARTPTS[vs{i}]"
            ));
            concat_in.push_str(&format!("[vs{i}]"));
        }
        fc.push(format!(
            "{concat_in}concat=n={}:v=1:a=0[vcut]",
            segments.len()
        ));
        "vcut"
    } else {
        "1:v"
    };

    let (scaled_w, scaled_h) = assets
        .follow
        .as_ref()
        .map_or((assets.frame_w, assets.frame_h), |f| (f.full_w, f.full_h));
    let mut v_chain = vec![format!("scale={scaled_w}:{scaled_h}:flags=lanczos")];
    if (speed - 1.0).abs() > 0.01 {
        v_chain.push(format!("setpts=(PTS-STARTPTS)/{speed:.4}"));
    } else {
        v_chain.push("setpts=PTS-STARTPTS".into());
    }
    let mut zooms = project.zooms.clone();
    if let Some(follow) = &assets.follow {
        v_chain.push("format=rgba".into());
        v_chain.push(format!(
            "sendcmd=f='{}',crop@follow=w={}:h={}:x={}:y={}:exact=1",
            follow.commands.to_string_lossy().replace('\\', "/"),
            assets.frame_w,
            assets.frame_h,
            follow.first.0,
            follow.first.1,
        ));
        for z in &mut zooms {
            if follow.full_w > assets.frame_w {
                z.target_x = 0.5;
            }
            if follow.full_h > assets.frame_h {
                z.target_y = 0.5;
            }
        }
    }

    if let Some((z_expr, cx_expr, cy_expr)) = build_zoom_expressions(&zooms, &segments, speed) {
        v_chain.push(format!(
            "scale=w='trunc(iw*({z_expr})/2)*2':h='trunc(ih*({z_expr})/2)*2':eval=frame:flags=bicubic"
        ));
        v_chain.push(format!(
            "crop=w={fw}:h={fh}:x='max(0,min(iw-{fw},(iw-{fw})*({cx_expr})))':y='max(0,min(ih-{fh},(ih-{fh})*({cy_expr})))'",
            fw = assets.frame_w,
            fh = assets.frame_h
        ));
    }

    if project.transition == "fade" || project.transition == "dissolve" {
        let fade_d = (out_duration_s * 0.18).clamp(0.08, 0.35);
        let fade_out_st = (out_duration_s - fade_d).max(0.0);
        v_chain.push(format!(
            "fade=t=in:st=0:d={fade_d:.3},fade=t=out:st={fade_out_st:.3}:d={fade_d:.3}"
        ));
    }

    v_chain.push("format=rgba".into());
    fc.push(format!("[{v_src_label}]{}[fg]", v_chain.join(",")));
    fc.push("[2:v]format=gray[mask]".into());
    fc.push("[fg][mask]alphamerge[fg_round]".into());
    fc.push(format!(
        "[0:v]format=rgba[bg];[bg][fg_round]overlay={x}:{y}:shortest=1[comp0]",
        x = assets.frame_x,
        y = assets.frame_y,
    ));

    let composed_label = if has_webcam {
        let ww = assets.webcam_rect.w as u32;
        let wh = assets.webcam_rect.h as u32;
        let wx = assets.webcam_rect.x as i32;
        let wy = assets.webcam_rect.y as i32;
        let flip = if project.webcam.mirror { "hflip," } else { "" };
        let wc_src = if multi_seg {
            let mut wcat = String::new();
            for (i, (a, b)) in segments.iter().enumerate() {
                fc.push(format!(
                    "[3:v]fps={target_fps},trim=start={a:.3}:end={b:.3},setpts=PTS-STARTPTS[ws{i}]"
                ));
                wcat.push_str(&format!("[ws{i}]"));
            }
            fc.push(format!("{wcat}concat=n={}:v=1:a=0[wcut]", segments.len()));
            "wcut"
        } else {
            "3:v"
        };
        let w_pts = if (speed - 1.0).abs() > 0.01 {
            format!("setpts=(PTS-STARTPTS)/{speed:.4},")
        } else {
            "setpts=PTS-STARTPTS,".into()
        };
        fc.push(format!(
            "[{wc_src}]{w_pts}{flip}scale={ww}:{wh}:force_original_aspect_ratio=increase,crop={ww}:{wh},format=rgba[wc_raw]"
        ));
        fc.push("[4:v]format=gray[wc_mask]".into());
        fc.push("[wc_raw][wc_mask]alphamerge[wc_bubble]".into());
        fc.push(format!(
            "[comp0][wc_bubble]overlay={wx}:{wy}:eof_action=pass[comp1]"
        ));
        "comp1"
    } else {
        "comp0"
    };
    let final_v_label = if let Some((_, mark)) = &assets.watermark {
        fc.push(format!(
            "[{watermark_input}:v]scale={w}:{h}:flags=lanczos,format=rgba[mark];[{composed_label}][mark]overlay={x}:{y}[marked]",
            w = mark.w,
            h = mark.h,
            x = mark.x,
            y = mark.y,
        ));
        "marked"
    } else {
        composed_label
    };

    if opts.preset == ExportPreset::Gif {
        fc.push(format!(
            "[{final_v_label}]fps={target_fps},split[g0][g1];[g0]palettegen=stats_mode=diff[gp];[g1][gp]paletteuse=dither=bayer:bayer_scale=3[vout]"
        ));
    } else {
        fc.push(format!("[{final_v_label}]fps={target_fps}[vout]"));
    }

    let map_audio = (has_audio || mixed_audio.is_some()) && opts.preset != ExportPreset::Gif;
    if map_audio && mixed_audio.is_some() {
        let index = if has_webcam { 5 } else { 3 };
        fc.push(format!(
            "[{index}:a:0]apad=whole_dur={out_duration_s:.6},atrim=end={out_duration_s:.6}[aout]"
        ));
    } else if map_audio {
        let a_src = if multi_seg {
            let mut aconcat_in = String::new();
            for (i, (a, b)) in segments.iter().enumerate() {
                fc.push(format!(
                    "[1:a]atrim=start={a:.3}:end={b:.3},asetpts=PTS-STARTPTS[as{i}]"
                ));
                aconcat_in.push_str(&format!("[as{i}]"));
            }
            fc.push(format!(
                "{aconcat_in}concat=n={}:v=0:a=1[acut]",
                segments.len()
            ));
            "acut"
        } else {
            "1:a"
        };
        if (speed - 1.0).abs() > 0.01 {
            fc.push(format!("[{a_src}]{}[aout]", build_atempo_chain(speed)));
        } else {
            fc.push(format!("[{a_src}]acopy[aout]"));
        }
    }

    args.extend([
        "-filter_complex".into(),
        fc.join(";"),
        "-map".into(),
        "[vout]".into(),
    ]);
    if map_audio {
        args.extend(["-map".into(), "[aout]".into()]);
    }
    args.extend(["-t".into(), format!("{out_duration_s:.3}")]);

    let (codec, preset, pix_fmt, quality, audio_codec, audio_bps) =
        match (opts.preset, software_fallback) {
            (ExportPreset::Gif, _) => {
                args.extend([
                    "-loop".into(),
                    "0".into(),
                    out_path.to_string_lossy().into_owned(),
                ]);
                return Ok(args);
            }
            (_, true) => ("libx264", "veryfast", "yuv420p", "19", "aac", 192_000),
            (ExportPreset::Share, false) => ("h264_nvenc", "p6", "yuv420p", "19", "aac", 192_000),
            (ExportPreset::Sharp, false) => ("hevc_nvenc", "p6", "p010le", "18", "aac", 256_000),
            (ExportPreset::Showcase, false) => {
                ("av1_nvenc", "p6", "p010le", "20", "libopus", 192_000)
            }
        };
    args.extend([
        "-c:v".into(),
        codec.into(),
        "-preset".into(),
        preset.into(),
        "-pix_fmt".into(),
        pix_fmt.into(),
        "-movflags".into(),
        "+faststart".into(),
    ]);
    if let Some(limit) = opts.max_size_mb {
        if !software_fallback {
            args.extend(["-rc".into(), "vbr".into()]);
        }
        args.extend(video_bitrate_args(video_bitrate_budget(
            limit,
            out_duration_s,
            if map_audio { audio_bps } else { 0 },
        )?));
    } else if let Some(bps) = opts.video_bitrate.filter(|&b| b > 0) {
        if !software_fallback {
            args.extend(["-rc".into(), "vbr".into()]);
        }
        args.extend(video_bitrate_args(bps));
    } else {
        let quality_flag = if software_fallback { "-crf" } else { "-cq" };
        args.extend([quality_flag.into(), quality.into()]);
    }
    if map_audio {
        args.extend([
            "-c:a".into(),
            audio_codec.into(),
            "-b:a".into(),
            audio_bps.to_string(),
        ]);
    }

    args.push(out_path.to_string_lossy().into_owned());
    Ok(args)
}

/// Removes orphaned Reaper temp artifacts in `dir` owned by the current user and older than
/// `max_age`, without touching active jobs or other users' files.
pub fn sweep_stale_temp_files(dir: &Path, max_age: std::time::Duration) -> usize {
    use std::os::unix::fs::MetadataExt;
    const PREFIXES: &[&str] = &[
        "reaper-job-",
        "reaper-gif-frames-",
        "reaper-gif-palette-",
        "reaper-encoder-probe-",
        "reaper-render-audio-",
        "reaper-export-",
    ];
    let my_uid = rustix::process::getuid().as_raw();
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut swept = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if !PREFIXES.iter().any(|prefix| name_str.starts_with(prefix)) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.uid() != my_uid {
            continue;
        }
        let stale = meta
            .modified()
            .ok()
            .and_then(|mtime| mtime.elapsed().ok())
            .is_some_and(|age| age >= max_age);
        if !stale {
            continue;
        }
        let removed = if meta.is_dir() {
            fs::remove_dir_all(&path).is_ok()
        } else {
            fs::remove_file(&path).is_ok()
        };
        if removed {
            swept += 1;
        }
    }
    swept
}

pub fn export_video(project: &VideoProject, opts: &ExportOptions) -> Result<ExportResult, String> {
    let never_cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    export_video_with_progress(project, opts, &never_cancel, |_| {})
}

pub fn export_video_with_progress<F>(
    project: &VideoProject,
    opts: &ExportOptions,
    cancel: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    mut on_progress: F,
) -> Result<ExportResult, String>
where
    F: FnMut(ExportProgress),
{
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    if !Path::new(&project.video_path).exists() {
        return Err("source video file does not exist on disk".into());
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(EXPORT_CANCELLED.into());
    }
    let size_limit = opts.max_size_mb.map(export_size_limit_bytes).transpose()?;
    let dir = exports_dir();
    let ext = match opts.preset {
        ExportPreset::Gif => "gif",
        _ => "mp4",
    };
    let stem = opts
        .output_name
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| {
            s.chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect::<String>()
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("reaper-{}", chrono::Local::now().format("%Y%m%d-%H%M%S")));
    let out_path: PathBuf = dir.join(format!("{stem}.{ext}"));
    let tmp_path: PathBuf = dir.join(format!(".{stem}-{}.{ext}", Uuid::new_v4().simple()));

    // Primary path: short-lived encoder-agnostic wgpu compositor + reaper-audio DSP worker
    // (covers Share/Sharp/Showcase AND GIF so cursors, clicks, and zooms are never dropped).
    let resolved = opts.resolve(project);
    let project = &resolved;
    if let Some(worker) = find_gpu_render_worker() {
        let proj_tmp =
            std::env::temp_dir().join(format!("reaper-job-{}.json", Uuid::new_v4().simple()));
        if let Ok(json) = serde_json::to_string(project) {
            if write_private_file(&proj_tmp, json.as_bytes()).is_ok() {
                let preset_name = match opts.preset {
                    ExportPreset::Share => "share",
                    ExportPreset::Showcase => "showcase",
                    ExportPreset::Sharp => "sharp",
                    ExportPreset::Gif => "gif",
                };
                let mut cmd = crate::capture::pdeathsig_command(&worker.to_string_lossy());
                cmd.arg(&proj_tmp)
                    .arg(&tmp_path)
                    .arg(preset_name)
                    .arg(opts.fps.clamp(24, 120).to_string())
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::piped());
                if opts.max_height.is_some() || opts.max_size_mb.is_some() {
                    cmd.arg(opts.max_height.unwrap_or_default().to_string());
                }
                if let Some(limit) = opts.max_size_mb {
                    cmd.arg(limit.to_string());
                }
                if let Some(h) = opts.canvas_height {
                    cmd.arg("--canvas-height").arg(h.to_string());
                }
                if let Some(bps) = opts.video_bitrate {
                    cmd.arg("--bitrate").arg(bps.to_string());
                }
                let mut child = match cmd.spawn() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = fs::remove_file(&proj_tmp);
                        let _ = fs::remove_file(&tmp_path);
                        return Err(format!("failed to launch reaper-render: {e}"));
                    }
                };
                let child_pid = child.id();
                let done = Arc::new(AtomicBool::new(false));
                let watcher_done = Arc::clone(&done);
                let watcher_cancel = Arc::clone(cancel);
                let watcher = std::thread::spawn(move || {
                    while !watcher_done.load(Ordering::Relaxed) {
                        if watcher_cancel.load(Ordering::Relaxed) {
                            if let Ok(raw) = i32::try_from(child_pid) {
                                if let Some(pid) = rustix::process::Pid::from_raw(raw) {
                                    let _ = rustix::process::kill_process(
                                        pid,
                                        rustix::process::Signal::TERM,
                                    );
                                }
                            }
                            break;
                        }
                        std::thread::sleep(std::time::Duration::from_millis(50));
                    }
                });
                let mut last_err = String::new();
                if let Some(stderr) = child.stderr.take() {
                    let reader = BufReader::new(stderr);
                    for line in reader.lines().map_while(Result::ok) {
                        if let Some(payload) = line.strip_prefix("REAPER_PROGRESS ") {
                            if let Ok(progress) = serde_json::from_str::<ExportProgress>(payload) {
                                on_progress(progress);
                            }
                        } else if !line.trim().is_empty() {
                            last_err = line;
                        }
                    }
                }
                let status = child.wait();
                done.store(true, Ordering::Relaxed);
                let _ = watcher.join();
                let _ = fs::remove_file(&proj_tmp);
                if cancel.load(Ordering::Relaxed) {
                    let _ = fs::remove_file(&tmp_path);
                    return Err(EXPORT_CANCELLED.into());
                }
                match status {
                    Ok(st) if st.success() && tmp_path.exists() => {
                        let size = publish_video_export(&tmp_path, &out_path, size_limit)?;
                        on_progress(ExportProgress {
                            frame: 1,
                            total_frames: 1,
                            percent: 100.0,
                            elapsed_ms: 0,
                            eta_ms: Some(0),
                            stage: "done".into(),
                            bytes: size,
                        });
                        return Ok(ExportResult {
                            output_path: out_path.to_string_lossy().into_owned(),
                            size_bytes: size,
                            preset: opts.preset,
                        });
                    }
                    Ok(_) => {
                        let _ = fs::remove_file(&tmp_path);
                        let tail = if last_err.is_empty() {
                            "reaper-render exited with an error"
                        } else {
                            last_err.as_str()
                        };
                        return Err(format!("reaper-render failed: {tail}"));
                    }
                    Err(e) => {
                        let _ = fs::remove_file(&tmp_path);
                        return Err(format!("reaper-render wait failed: {e}"));
                    }
                }
            }
        }
    }

    render_with_ffmpeg(project, opts, &tmp_path, cancel)?;

    let size = publish_video_export(&tmp_path, &out_path, size_limit)?;
    Ok(ExportResult {
        output_path: out_path.to_string_lossy().into_owned(),
        size_bytes: size,
        preset: opts.preset,
    })
}

/// The fallback when no Vulkan worker is installed: one ffmpeg filtergraph with the same
/// layout, reframe track and mark as the GPU export, writing `tmp_path`.
pub fn render_with_ffmpeg(
    project: &VideoProject,
    opts: &ExportOptions,
    tmp_path: &Path,
    cancel: &std::sync::Arc<std::sync::atomic::AtomicBool>,
) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let assets = prepare_export_assets(project, opts)?;
    let source = Path::new(&project.video_path);
    let owned_mix = crate::project::owned_voiceovers(&project.audio_mix);
    let mixed_audio = if opts.preset != ExportPreset::Gif
        && reaper_audio::has_unmuted_source_audio(source, &owned_mix, &project.audio_tracks)
            .map_err(|e| e.to_string())?
    {
        let edl = reaper_audio::EditDecisionList::build_with_ramps(
            project.trim.start_ms,
            project.trim.end_ms,
            &project.trim.cuts,
            project.trim.speed,
            &project.trim.speed_ramps,
        );
        if edl.segments_ms.is_empty() {
            return Err("all footage is cut; nothing left to export".into());
        }
        let mix = assets.dir.join("studio-audio.opus");
        reaper_audio::render_studio_mix_with_tracks(
            source,
            &edl,
            &owned_mix,
            &project.audio_tracks,
            &mix,
        )
        .map_err(|e| format!("rendering Studio audio mix: {e}"))?;
        Some(mix)
    } else {
        None
    };
    let args = build_export_args_with_encoder(
        project,
        opts,
        tmp_path,
        &assets,
        false,
        mixed_audio.as_deref(),
        false,
    )?;

    if cancel.load(Ordering::Relaxed) {
        return Err(EXPORT_CANCELLED.into());
    }
    let mut out = run_cancellable(Command::new("ffmpeg").args(&args), cancel)
        .map_err(|e| cancelled_or(e, tmp_path, "ffmpeg failed"))?;

    if !out.status.success() && opts.preset != ExportPreset::Gif {
        let _ = fs::remove_file(tmp_path);
        let sw_args = build_export_args_with_encoder(
            project,
            opts,
            tmp_path,
            &assets,
            false,
            mixed_audio.as_deref(),
            true,
        )?;
        out = run_cancellable(Command::new("ffmpeg").args(&sw_args), cancel)
            .map_err(|e| cancelled_or(e, tmp_path, "ffmpeg fallback failed"))?;
    }

    if !out.status.success() {
        let _ = fs::remove_file(tmp_path);
        let err = String::from_utf8_lossy(&out.stderr);
        let tail = err
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("ffmpeg export failed");
        return Err(tail.to_string());
    }

    Ok(())
}

fn write_private_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?
        .write_all(bytes)
}

fn run_cancellable(
    cmd: &mut Command,
    cancel: &std::sync::atomic::AtomicBool,
) -> Result<std::process::Output, String> {
    use std::io::Read;
    use std::process::Stdio;
    use std::sync::atomic::Ordering;
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stderr = child.stderr.take();
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stderr {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let stderr = reader.join().unwrap_or_default();
                return Ok(std::process::Output {
                    status,
                    stdout: Vec::new(),
                    stderr,
                });
            }
            Ok(None) if cancel.load(Ordering::Relaxed) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(EXPORT_CANCELLED.into());
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(e.to_string());
            }
        }
    }
}

fn cancelled_or(err: String, tmp_path: &Path, context: &str) -> String {
    let _ = fs::remove_file(tmp_path);
    if err == EXPORT_CANCELLED {
        err
    } else {
        format!("{context}: {err}")
    }
}

fn publish_video_export(
    temp: &Path,
    output: &Path,
    size_limit: Option<f64>,
) -> Result<u64, String> {
    let result = (|| {
        let size = fs::metadata(temp)
            .map_err(|e| format!("failed to read export size: {e}"))?
            .len();
        if size_limit.is_some_and(|limit| size as f64 >= limit) {
            return Err("export exceeds the requested size limit".into());
        }
        fs::rename(temp, output).map_err(|e| format!("failed to publish export: {e}"))?;
        Ok(size)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

fn find_gpu_render_worker() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("reaper-render");
            if sibling.is_file() {
                return Some(sibling);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{BackdropConfig, FrameStyle, VideoTrimRange, WebcamConfig};
    use crate::telemetry::EasingStyle;

    #[test]
    fn export_options_default_to_no_size_limit() -> serde_json::Result<()> {
        let opts: ExportOptions = serde_json::from_str(r#"{"preset":"share"}"#)?;
        assert_eq!(opts.max_size_mb, None);
        Ok(())
    }

    #[test]
    fn size_limit_rejects_an_oversized_file_before_replacing_existing_export() -> std::io::Result<()>
    {
        let dir = std::env::temp_dir().join(format!("reaper-size-limit-{}", Uuid::new_v4()));
        fs::create_dir(&dir)?;
        let temp = dir.join("pending.mp4");
        let output = dir.join("published.mp4");
        fs::write(&output, b"original")?;
        fs::write(&temp, [0; 10])?;
        assert!(publish_video_export(&temp, &output, Some(10.0)).is_err());
        assert_eq!(fs::read(&output)?, b"original");
        assert!(!temp.exists());
        fs::write(&temp, [0; 9])?;
        assert_eq!(publish_video_export(&temp, &output, Some(10.0)), Ok(9));
        assert_eq!(fs::metadata(&output)?.len(), 9);
        fs::remove_dir_all(dir)
    }

    #[test]
    fn builds_wysiwyg_nvenc_args_with_zoom_gradient_mask_and_atempo() {
        let proj = VideoProject {
            id: "vid-1".into(),
            revision: 1,
            title: "Demo".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: "/tmp/in.mp4".into(),
            proxy_path: None,
            peaks_path: None,
            poster_path: None,
            webcam_path: None,
            telemetry_path: None,
            cursor_baked_in: false,
            audio_tracks: vec![],
            first_frame_mono_us: None,
            width: 1280,
            height: 720,
            fps: 60,
            duration_ms: 10_000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle {
                padding: 48.0,
                radius: 18.0,
                ..FrameStyle::default()
            },
            trim: VideoTrimRange {
                start_ms: 1000,
                end_ms: 7000,
                cuts: vec![],
                speed: 2.5,
                speed_ramps: vec![],
            },
            zooms: vec![ZoomKeyframe {
                id: "z1".into(),
                start_ms: 2000,
                end_ms: 5000,
                target_x: 0.7,
                target_y: 0.3,
                scale: 1.8,
                easing: EasingStyle::Smooth,
                auto: false,
            }],
            chapters: vec![],
            transition: "fade".into(),
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.0,
            cursor_style: "default".into(),
            captions: vec![],
            show_captions: false,
            webcam: WebcamConfig::default(),
            audio_mix: reaper_audio::AudioMixConfig::default(),
            preview_audio_path: None,
            monitor_tracks: vec![],
            monitor_switches: vec![],
            monitor_transition_ms: 320,
            telemetry: None,
            format: None,
            watermark: None,
        };
        let opts = ExportOptions {
            preset: ExportPreset::Sharp,
            fps: 60,
            max_height: Some(720),
            max_size_mb: None,
            output_name: Some("launch".into()),
            canvas_height: None,
            video_bitrate: None,
            watermark: None,
        };
        let assets = prepare_export_assets(&proj, &opts).unwrap();
        assert!(assets.backdrop_ppm.exists());
        assert!(assets.frame_mask_pgm.exists());
        let args =
            build_nvenc_export_args(&proj, &opts, Path::new("/tmp/launch.mp4"), &assets, true)
                .unwrap();
        let fc = args
            .iter()
            .skip_while(|a| *a != "-filter_complex")
            .nth(1)
            .unwrap();
        assert!(args.contains(&"hevc_nvenc".to_string()));
        assert!(fc.contains("alphamerge"));
        assert!(fc.contains("overlay=48:48"));
        assert!(fc.contains("eval=frame"));
        assert!(fc.contains("atempo=2.0,atempo=1.2500"));

        let opts = ExportOptions {
            max_size_mb: Some(10.0),
            ..opts
        };
        for software in [true, false] {
            let args = build_export_args_with_encoder(
                &proj,
                &opts,
                Path::new("/tmp/launch.mp4"),
                &assets,
                false,
                Some(Path::new("/tmp/studio-audio.opus")),
                software,
            )
            .unwrap();
            assert!(args
                .windows(2)
                .any(|pair| pair == ["-i", "/tmp/studio-audio.opus"]));
            let fc = &args[args
                .iter()
                .position(|arg| arg == "-filter_complex")
                .unwrap()
                + 1];
            assert!(fc.contains("[3:a:0]apad"));
            assert!(!fc.contains("atempo="));
            assert!(args.iter().any(|arg| arg == "-maxrate"));
        }
    }

    #[test]
    fn authoritative_cuts_reject_empty_timeline_and_seek_single_survivor() {
        let mut proj = VideoProject {
            id: "vid-cut".into(),
            revision: 1,
            title: "Cut Test".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: "/tmp/in.mp4".into(),
            proxy_path: None,
            peaks_path: None,
            poster_path: None,
            webcam_path: None,
            telemetry_path: None,
            cursor_baked_in: false,
            audio_tracks: vec![],
            first_frame_mono_us: None,
            width: 640,
            height: 360,
            fps: 30,
            duration_ms: 3000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle::default(),
            trim: VideoTrimRange {
                start_ms: 0,
                end_ms: 3000,
                cuts: vec![[0, 3000]],
                speed: 1.0,
                speed_ramps: vec![],
            },
            zooms: vec![],
            chapters: vec![],
            transition: "cut".into(),
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.0,
            cursor_style: "default".into(),
            captions: vec![],
            show_captions: false,
            webcam: WebcamConfig::default(),
            audio_mix: reaper_audio::AudioMixConfig::default(),
            preview_audio_path: None,
            monitor_tracks: vec![],
            monitor_switches: vec![],
            monitor_transition_ms: 320,
            telemetry: None,
            format: None,
            watermark: None,
        };
        let opts = ExportOptions {
            preset: ExportPreset::Share,
            fps: 30,
            max_height: None,
            max_size_mb: None,
            output_name: None,
            canvas_height: None,
            video_bitrate: None,
            watermark: None,
        };
        let assets = prepare_export_assets(&proj, &opts).unwrap();
        assert!(
            build_nvenc_export_args(&proj, &opts, Path::new("/tmp/out.mp4"), &assets, false)
                .is_err()
        );

        proj.trim.cuts = vec![[0, 1000]];
        let args = build_nvenc_export_args(&proj, &opts, Path::new("/tmp/out.mp4"), &assets, false)
            .unwrap();
        let ss_val = args.iter().skip_while(|a| *a != "-ss").nth(1).unwrap();
        assert_eq!(ss_val, "1.000");
        assert_eq!(map_source_s_to_output_s(2.5, &[(1.0, 3.0)], 1.0), Some(1.5));
    }

    #[test]
    fn builds_gif_palette_and_chains_atempo_safely() {
        assert_eq!(build_atempo_chain(3.0), "atempo=2.0,atempo=1.5000");
        assert_eq!(build_atempo_chain(0.5), "atempo=0.5000");
        assert_eq!(
            kept_segments(0, 10_000, &[[2000, 4000]]),
            vec![(0.0, 2.0), (4.0, 10.0)]
        );
    }

    #[test]
    fn end_to_end_ffmpeg_wysiwyg_filtergraph_renders_valid_mp4() {
        let tmp = std::env::temp_dir().join(format!("reaper-e2e-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&tmp).unwrap();
        let src_mp4 = tmp.join("in.mp4");
        let out_mp4 = tmp.join("out.mp4");
        let gen = Command::new("ffmpeg")
            .args([
                "-y",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=320x180:rate=30:duration=1",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=1",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
            ])
            .arg(&src_mp4)
            .status();
        assert!(
            gen.is_ok_and(|s| s.success()),
            "ffmpeg is required to run end-to-end export test (never silently skip)"
        );
        let proj = VideoProject {
            id: "vid-e2e".into(),
            revision: 1,
            title: "E2E".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: src_mp4.to_string_lossy().into_owned(),
            proxy_path: None,
            peaks_path: None,
            poster_path: None,
            webcam_path: None,
            telemetry_path: None,
            cursor_baked_in: false,
            audio_tracks: vec![],
            first_frame_mono_us: None,
            width: 320,
            height: 180,
            fps: 30,
            duration_ms: 1000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle {
                padding: 24.0,
                radius: 14.0,
                shadow: 0.6,
                ..FrameStyle::default()
            },
            trim: VideoTrimRange {
                start_ms: 0,
                end_ms: 900,
                cuts: vec![],
                speed: 1.5,
                speed_ramps: vec![],
            },
            zooms: vec![ZoomKeyframe {
                id: "z1".into(),
                start_ms: 150,
                end_ms: 750,
                target_x: 0.65,
                target_y: 0.4,
                scale: 1.6,
                easing: EasingStyle::Smooth,
                auto: false,
            }],
            chapters: vec![],
            transition: "fade".into(),
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.0,
            cursor_style: "default".into(),
            captions: vec![],
            show_captions: false,
            webcam: WebcamConfig::default(),
            audio_mix: reaper_audio::AudioMixConfig::default(),
            preview_audio_path: None,
            monitor_tracks: vec![],
            monitor_switches: vec![],
            monitor_transition_ms: 320,
            telemetry: None,
            format: None,
            watermark: None,
        };
        let opts = ExportOptions {
            preset: ExportPreset::Share,
            fps: 30,
            max_height: None,
            max_size_mb: None,
            output_name: None,
            canvas_height: None,
            video_bitrate: None,
            watermark: None,
        };
        let assets = prepare_export_assets(&proj, &opts).unwrap();
        let args = build_nvenc_export_args(&proj, &opts, &out_mp4, &assets, true).unwrap();
        let run = Command::new("ffmpeg").args(&args).output().unwrap();
        assert!(
            run.status.success(),
            "ffmpeg wysiwyg export failed: {}",
            String::from_utf8_lossy(&run.stderr)
        );
        let meta = fs::metadata(&out_mp4).unwrap();
        assert!(meta.len() > 1000, "exported mp4 was unexpectedly tiny");
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn sweep_stale_temp_files_removes_only_matching_stale_entries() {
        let tmp = std::env::temp_dir().join(format!("reaper-sweep-test-{}", Uuid::new_v4()));
        let _ = fs::create_dir_all(&tmp);
        let stale_job = tmp.join("reaper-job-old.json");
        let stale_dir = tmp.join("reaper-gif-frames-old");
        let unrelated = tmp.join("keep-me.txt");
        let _ = fs::write(&stale_job, "{}");
        let _ = fs::create_dir_all(&stale_dir);
        let _ = fs::write(stale_dir.join("frames.nut"), "x");
        let _ = fs::write(&unrelated, "keep");

        assert_eq!(
            sweep_stale_temp_files(&tmp, std::time::Duration::from_secs(3600)),
            0
        );
        assert!(stale_job.exists() && stale_dir.exists() && unrelated.exists());

        assert_eq!(sweep_stale_temp_files(&tmp, std::time::Duration::ZERO), 2);
        assert!(!stale_job.exists() && !stale_dir.exists());
        assert!(unrelated.exists());
        let _ = fs::remove_dir_all(&tmp);
    }
}
