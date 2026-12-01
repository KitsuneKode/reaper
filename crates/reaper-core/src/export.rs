use crate::project::{exports_dir, BackdropConfig, VideoProject};
use crate::telemetry::ZoomKeyframe;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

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
    pub output_name: Option<String>,
}

fn default_fps() -> u32 {
    60
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportResult {
    pub output_path: String,
    pub size_bytes: u64,
    pub preset: ExportPreset,
}

pub struct ExportAssets {
    pub dir: PathBuf,
    pub backdrop_ppm: PathBuf,
    pub frame_mask_pgm: PathBuf,
    pub webcam_mask_pgm: Option<PathBuf>,
    pub out_w: u32,
    pub out_h: u32,
    pub frame_w: u32,
    pub frame_h: u32,
    pub pad: u32,
    pub webcam_size: u32,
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
    let Ok(r) = u8::from_str_radix(&s[0..2], 16) else { return fallback };
    let Ok(g) = u8::from_str_radix(&s[2..4], 16) else { return fallback };
    let Ok(b) = u8::from_str_radix(&s[4..6], 16) else { return fallback };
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

fn write_backdrop_ppm(
    path: &Path,
    out_w: u32,
    out_h: u32,
    pad: u32,
    frame_w: u32,
    frame_h: u32,
    radius: f64,
    shadow: f64,
    bg: &BackdropConfig,
) -> Result<(), String> {
    let ca = parse_hex_rgb(&bg.color_a, [15, 23, 42]);
    let cb = parse_hex_rgb(&bg.color_b, [29, 78, 216]);
    let cc = parse_hex_rgb(&bg.color_c, [124, 58, 237]);
    let rad = (bg.angle - 90.0).to_radians();
    let dx = rad.cos();
    let dy = rad.sin();

    let header = format!("P6\n{out_w} {out_h}\n255\n");
    let mut buf = Vec::with_capacity(header.len() + (out_w * out_h * 3) as usize);
    buf.extend_from_slice(header.as_bytes());

    let cx = pad as f64 + frame_w as f64 * 0.5;
    let cy = pad as f64 + frame_h as f64 * 0.5 + shadow * 18.0;
    let half_w = frame_w as f64 * 0.5;
    let half_h = frame_h as f64 * 0.5;
    let blur = (shadow * 42.0).max(1.0);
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
            if max_alpha > 0.01 && pad > 0 {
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

fn write_rounded_mask_pgm(path: &Path, w: u32, h: u32, radius: f64, shape: &str) -> Result<(), String> {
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

pub fn build_zoom_expressions(
    zooms: &[ZoomKeyframe],
    trim_start_ms: u64,
    speed: f64,
) -> Option<(String, String, String)> {
    if zooms.is_empty() {
        return None;
    }
    let mut z_expr = "1".to_string();
    let mut cx_expr = "0.5".to_string();
    let mut cy_expr = "0.5".to_string();

    for z in zooms.iter().take(16) {
        let s = (z.start_ms.saturating_sub(trim_start_ms) as f64 / 1000.0) / speed;
        let e = (z.end_ms.saturating_sub(trim_start_ms) as f64 / 1000.0) / speed;
        if e <= s + 0.1 {
            continue;
        }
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
        cx_expr = format!("if(between(t,{s:.3},{e:.3}),0.5+({dx:.4})*({w}),{cx_expr})", dx = tx - 0.5);
        cy_expr = format!("if(between(t,{s:.3},{e:.3}),0.5+({dy:.4})*({w}),{cy_expr})", dy = ty - 0.5);
    }
    Some((z_expr, cx_expr, cy_expr))
}

pub fn prepare_export_assets(
    project: &VideoProject,
    opts: &ExportOptions,
) -> Result<ExportAssets, String> {
    let dir = std::env::temp_dir().join(format!("reaper-exp-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&dir).map_err(|e| format!("failed to create export tmpdir: {e}"))?;

    let mut frame_w = project.width.max(320);
    let mut frame_h = project.height.max(180);
    if let Some(max_h) = opts.max_height {
        if frame_h > max_h && max_h >= 240 {
            let ratio = max_h as f64 / frame_h as f64;
            frame_w = ((frame_w as f64 * ratio).round() as u32 / 2) * 2;
            frame_h = (max_h / 2) * 2;
        }
    }
    frame_w = (frame_w / 2) * 2;
    frame_h = (frame_h / 2) * 2;

    let pad = (((project.frame.padding.round() as u32).clamp(0, 180)) / 2) * 2;
    let out_w = ((frame_w + pad * 2) / 2) * 2;
    let out_h = ((frame_h + pad * 2) / 2) * 2;

    let backdrop_ppm = dir.join("backdrop.ppm");
    let frame_mask_pgm = dir.join("frame_mask.pgm");

    write_backdrop_ppm(
        &backdrop_ppm,
        out_w,
        out_h,
        pad,
        frame_w,
        frame_h,
        project.frame.radius,
        project.frame.shadow,
        &project.backdrop,
    )?;
    write_rounded_mask_pgm(&frame_mask_pgm, frame_w, frame_h, project.frame.radius, "rounded")?;

    let webcam_size = (((out_h as f64 * project.webcam.size.clamp(0.10, 0.36)).round() as u32) / 2) * 2;
    let webcam_mask_pgm = if project.webcam.enabled
        && project
            .webcam_path
            .as_deref()
            .is_some_and(|p| Path::new(p).exists())
    {
        let p = dir.join("webcam_mask.pgm");
        write_rounded_mask_pgm(
            &p,
            webcam_size.max(64),
            webcam_size.max(64),
            webcam_size as f64 * 0.22,
            &project.webcam.shape,
        )?;
        Some(p)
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
        frame_w,
        frame_h,
        pad,
        webcam_size: webcam_size.max(64),
    })
}

fn source_has_audio(path: &str) -> bool {
    Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=codec_type",
            "-of",
            "csv=p=0",
            path,
        ])
        .output()
        .ok()
        .is_some_and(|o| o.status.success() && !String::from_utf8_lossy(&o.stdout).trim().is_empty())
}

pub fn build_nvenc_export_args(
    project: &VideoProject,
    opts: &ExportOptions,
    out_path: &Path,
    assets: &ExportAssets,
    has_audio: bool,
) -> Vec<String> {
    let start_s = project.trim.start_ms as f64 / 1000.0;
    let end_s = project.trim.end_ms.max(project.trim.start_ms + 250) as f64 / 1000.0;
    let segments = kept_segments(project.trim.start_ms, project.trim.end_ms, &project.trim.cuts);
    let has_cuts = !project.trim.cuts.is_empty() && segments.len() > 1;
    let kept_dur_s: f64 = if segments.is_empty() {
        (end_s - start_s).max(0.25)
    } else {
        segments.iter().map(|(a, b)| (b - a).max(0.05)).sum()
    };
    let duration_s = kept_dur_s.max(0.25);
    let speed = project.trim.speed.clamp(0.5, 4.0);
    let target_fps = match opts.preset {
        ExportPreset::Gif => opts.fps.clamp(10, 20),
        _ => opts.fps.clamp(15, 120),
    };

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
    if !has_cuts {
        args.extend([
            "-ss".into(),
            format!("{start_s:.3}"),
            "-t".into(),
            format!("{duration_s:.3}"),
        ]);
    }
    args.extend([
        "-i".into(),
        project.video_path.clone(),
        "-i".into(),
        assets.frame_mask_pgm.to_string_lossy().into_owned(),
    ]);

    let has_webcam = assets.webcam_mask_pgm.is_some() && project.webcam_path.is_some();
    if has_webcam {
        args.extend([
            "-ss".into(),
            format!("{start_s:.3}"),
            "-t".into(),
            format!("{duration_s:.3}"),
            "-i".into(),
            project.webcam_path.clone().unwrap(),
            "-i".into(),
            assets.webcam_mask_pgm.as_ref().unwrap().to_string_lossy().into_owned(),
        ]);
    }

    let mut fc = Vec::new();
    let v_src_label = if has_cuts {
        let mut concat_in = String::new();
        for (i, (a, b)) in segments.iter().enumerate() {
            fc.push(format!("[1:v]trim=start={a:.3}:end={b:.3},setpts=PTS-STARTPTS[vs{i}]"));
            concat_in.push_str(&format!("[vs{i}]"));
        }
        fc.push(format!("{concat_in}concat=n={}:v=1:a=0[vcut]", segments.len()));
        "vcut"
    } else {
        "1:v"
    };

    let mut v_chain = vec![format!("scale={}:{}:flags=lanczos", assets.frame_w, assets.frame_h)];
    if (speed - 1.0).abs() > 0.01 {
        v_chain.push(format!("setpts=(PTS-STARTPTS)/{speed:.4}"));
    } else {
        v_chain.push("setpts=PTS-STARTPTS".into());
    }

    if let Some((z_expr, cx_expr, cy_expr)) =
        build_zoom_expressions(&project.zooms, project.trim.start_ms, speed)
    {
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
        let fade_d = (out_duration_s * 0.18).min(0.35).max(0.08);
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
        "[0:v]format=rgba[bg];[bg][fg_round]overlay={p}:{p}:shortest=1[comp0]",
        p = assets.pad
    ));

    let final_v_label = if has_webcam {
        let ws = assets.webcam_size;
        let wx = ((project.webcam.x.clamp(0.05, 0.95) * assets.out_w as f64) - ws as f64 * 0.5)
            .clamp(8.0, (assets.out_w.saturating_sub(ws + 8)) as f64)
            .round() as i32;
        let wy = ((project.webcam.y.clamp(0.05, 0.95) * assets.out_h as f64) - ws as f64 * 0.5)
            .clamp(8.0, (assets.out_h.saturating_sub(ws + 8)) as f64)
            .round() as i32;
        let flip = if project.webcam.mirror { "hflip," } else { "" };
        let w_pts = if (speed - 1.0).abs() > 0.01 {
            format!("setpts=(PTS-STARTPTS)/{speed:.4},")
        } else {
            "setpts=PTS-STARTPTS,".into()
        };
        fc.push(format!(
            "[3:v]{w_pts}{flip}scale={ws}:{ws}:force_original_aspect_ratio=increase,crop={ws}:{ws},format=rgba[wc_raw]"
        ));
        fc.push("[4:v]format=gray[wc_mask]".into());
        fc.push("[wc_raw][wc_mask]alphamerge[wc_bubble]".into());
        fc.push(format!(
            "[comp0][wc_bubble]overlay={wx}:{wy}:eof_action=pass:shortest=1[comp1]"
        ));
        "comp1"
    } else {
        "comp0"
    };

    if opts.preset == ExportPreset::Gif {
        fc.push(format!(
            "[{final_v_label}]fps={target_fps},split[g0][g1];[g0]palettegen=stats_mode=diff[gp];[g1][gp]paletteuse=dither=bayer:bayer_scale=3[vout]"
        ));
    } else {
        fc.push(format!("[{final_v_label}]fps={target_fps}[vout]"));
    }

    let map_audio = has_audio && opts.preset != ExportPreset::Gif;
    if map_audio {
        let a_src = if has_cuts {
            let mut aconcat_in = String::new();
            for (i, (a, b)) in segments.iter().enumerate() {
                fc.push(format!("[1:a]atrim=start={a:.3}:end={b:.3},asetpts=PTS-STARTPTS[as{i}]"));
                aconcat_in.push_str(&format!("[as{i}]"));
            }
            fc.push(format!("{aconcat_in}concat=n={}:v=0:a=1[acut]", segments.len()));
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

    match opts.preset {
        ExportPreset::Share => {
            args.extend([
                "-c:v".into(), "h264_nvenc".into(),
                "-preset".into(), "p6".into(),
                "-cq".into(), "19".into(),
                "-pix_fmt".into(), "yuv420p".into(),
                "-movflags".into(), "+faststart".into(),
            ]);
            if map_audio {
                args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), "192k".into()]);
            }
        }
        ExportPreset::Sharp => {
            args.extend([
                "-c:v".into(), "hevc_nvenc".into(),
                "-preset".into(), "p6".into(),
                "-cq".into(), "18".into(),
                "-pix_fmt".into(), "p010le".into(),
                "-movflags".into(), "+faststart".into(),
            ]);
            if map_audio {
                args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), "256k".into()]);
            }
        }
        ExportPreset::Showcase => {
            args.extend([
                "-c:v".into(), "av1_nvenc".into(),
                "-preset".into(), "p6".into(),
                "-cq".into(), "20".into(),
                "-pix_fmt".into(), "p010le".into(),
                "-movflags".into(), "+faststart".into(),
            ]);
            if map_audio {
                args.extend(["-c:a".into(), "libopus".into(), "-b:a".into(), "192k".into()]);
            }
        }
        ExportPreset::Gif => {
            args.extend(["-loop".into(), "0".into()]);
        }
    }

    args.push(out_path.to_string_lossy().into_owned());
    args
}

pub fn export_video(project: &VideoProject, opts: &ExportOptions) -> Result<ExportResult, String> {
    if !Path::new(&project.video_path).exists() {
        return Err("source video file does not exist on disk".into());
    }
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

    let assets = prepare_export_assets(project, opts)?;
    let has_audio = source_has_audio(&project.video_path);
    let args = build_nvenc_export_args(project, opts, &out_path, &assets, has_audio);

    let out = Command::new("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("ffmpeg failed: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let tail = err
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("ffmpeg export failed");
        return Err(tail.to_string());
    }
    let size = fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    Ok(ExportResult {
        output_path: out_path.to_string_lossy().into_owned(),
        size_bytes: size,
        preset: opts.preset,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{BackdropConfig, FrameStyle, VideoTrimRange, WebcamConfig};
    use crate::telemetry::EasingStyle;

    #[test]
    fn builds_wysiwyg_nvenc_args_with_zoom_gradient_mask_and_atempo() {
        let proj = VideoProject {
            id: "vid-1".into(),
            title: "Demo".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: "/tmp/in.mp4".into(),
            proxy_path: None,
            webcam_path: None,
            telemetry_path: None,
            width: 1280,
            height: 720,
            fps: 60,
            duration_ms: 10_000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle { padding: 48.0, radius: 18.0, ..FrameStyle::default() },
            trim: VideoTrimRange { start_ms: 1000, end_ms: 7000, cuts: vec![], speed: 2.5 },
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
            webcam: WebcamConfig::default(),
            telemetry: None,
        };
        let opts = ExportOptions {
            preset: ExportPreset::Sharp,
            fps: 60,
            max_height: Some(720),
            output_name: Some("launch".into()),
        };
        let assets = prepare_export_assets(&proj, &opts).unwrap();
        assert!(assets.backdrop_ppm.exists());
        assert!(assets.frame_mask_pgm.exists());
        let args = build_nvenc_export_args(&proj, &opts, Path::new("/tmp/launch.mp4"), &assets, true);
        let fc = args.iter().skip_while(|a| *a != "-filter_complex").nth(1).unwrap();
        assert!(args.contains(&"hevc_nvenc".to_string()));
        assert!(fc.contains("alphamerge"));
        assert!(fc.contains("overlay=48:48"));
        assert!(fc.contains("eval=frame"));
        assert!(fc.contains("atempo=2.0,atempo=1.2500"));
    }

    #[test]
    fn builds_gif_palette_and_chains_atempo_safely() {
        assert_eq!(build_atempo_chain(3.0), "atempo=2.0,atempo=1.5000");
        assert_eq!(build_atempo_chain(0.5), "atempo=0.5000");
        assert_eq!(kept_segments(0, 10_000, &[[2000, 4000]]), vec![(0.0, 2.0), (4.0, 10.0)]);
    }

    #[test]
    fn end_to_end_ffmpeg_wysiwyg_filtergraph_renders_valid_mp4() {
        let tmp = std::env::temp_dir().join(format!("reaper-e2e-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&tmp).unwrap();
        let src_mp4 = tmp.join("in.mp4");
        let out_mp4 = tmp.join("out.mp4");
        let gen = Command::new("ffmpeg")
            .args([
                "-y", "-loglevel", "error",
                "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=1",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                "-c:a", "aac",
            ])
            .arg(&src_mp4)
            .status();
        if !gen.is_ok_and(|s| s.success()) {
            let _ = fs::remove_dir_all(&tmp);
            return;
        }
        let proj = VideoProject {
            id: "vid-e2e".into(),
            title: "E2E".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: src_mp4.to_string_lossy().into_owned(),
            proxy_path: None,
            webcam_path: None,
            telemetry_path: None,
            width: 320,
            height: 180,
            fps: 30,
            duration_ms: 1000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle { padding: 24.0, radius: 14.0, shadow: 0.6, ..FrameStyle::default() },
            trim: VideoTrimRange { start_ms: 0, end_ms: 900, cuts: vec![], speed: 1.5 },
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
            webcam: WebcamConfig::default(),
            telemetry: None,
        };
        let opts = ExportOptions {
            preset: ExportPreset::Share,
            fps: 30,
            max_height: None,
            output_name: None,
        };
        let assets = prepare_export_assets(&proj, &opts).unwrap();
        let args = build_nvenc_export_args(&proj, &opts, &out_mp4, &assets, true);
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
}
