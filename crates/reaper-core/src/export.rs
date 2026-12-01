use crate::project::{exports_dir, VideoProject};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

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

pub fn build_nvenc_export_args(
    project: &VideoProject,
    opts: &ExportOptions,
    out_path: &Path,
) -> Vec<String> {
    let start_s = project.trim.start_ms as f64 / 1000.0;
    let end_s = project.trim.end_ms.max(project.trim.start_ms + 250) as f64 / 1000.0;
    let duration_s = (end_s - start_s).max(0.25);
    let pad = (project.frame.padding.round() as i32).clamp(0, 240);
    let speed = project.trim.speed.clamp(0.5, 4.0);
    let bg_hex = project.backdrop.color_a.trim_start_matches('#');
    let safe_bg = if bg_hex.len() == 6 && bg_hex.chars().all(|c| c.is_ascii_hexdigit()) {
        bg_hex
    } else {
        "0f172a"
    };

    let mut vf_parts = Vec::new();
    if (speed - 1.0).abs() > 0.01 {
        vf_parts.push(format!("setpts=PTS/{speed:.3}"));
    }
    if let Some(max_h) = opts.max_height {
        let even_h = (max_h / 2) * 2;
        vf_parts.push(format!("scale=-2:min(ih\\,{even_h})"));
    }
    if pad > 0 {
        let even_pad = (pad / 2) * 2;
        vf_parts.push(format!(
            "pad=iw+{p2}:ih+{p2}:{p}:{p}:color=0x{safe_bg}",
            p = even_pad,
            p2 = even_pad * 2
        ));
    }
    vf_parts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2".into());

    let mut args = vec![
        "-y".into(),
        "-ss".into(),
        format!("{start_s:.3}"),
        "-t".into(),
        format!("{duration_s:.3}"),
        "-i".into(),
        project.video_path.clone(),
        "-r".into(),
        opts.fps.clamp(15, 120).to_string(),
        "-vf".into(),
        vf_parts.join(","),
    ];

    match opts.preset {
        ExportPreset::Share => {
            args.extend([
                "-c:v".into(), "h264_nvenc".into(),
                "-preset".into(), "p6".into(),
                "-cq".into(), "19".into(),
                "-pix_fmt".into(), "yuv420p".into(),
                "-movflags".into(), "+faststart".into(),
                "-c:a".into(), "aac".into(),
                "-b:a".into(), "192k".into(),
            ]);
        }
        ExportPreset::Sharp => {
            args.extend([
                "-c:v".into(), "hevc_nvenc".into(),
                "-preset".into(), "p6".into(),
                "-cq".into(), "18".into(),
                "-pix_fmt".into(), "p010le".into(),
                "-movflags".into(), "+faststart".into(),
                "-c:a".into(), "aac".into(),
                "-b:a".into(), "256k".into(),
            ]);
        }
        ExportPreset::Showcase => {
            args.extend([
                "-c:v".into(), "av1_nvenc".into(),
                "-preset".into(), "p6".into(),
                "-cq".into(), "20".into(),
                "-pix_fmt".into(), "p010le".into(),
                "-movflags".into(), "+faststart".into(),
                "-c:a".into(), "libopus".into(),
                "-b:a".into(), "192k".into(),
            ]);
        }
        ExportPreset::Gif => {
            args.extend([
                "-loop".into(), "0".into(),
            ]);
        }
    }

    args.push(out_path.to_string_lossy().into_owned());
    args
}

pub fn export_video(project: &VideoProject, opts: &ExportOptions) -> Result<ExportResult, String> {
    let dir = exports_dir();
    let ext = match opts.preset {
        ExportPreset::Gif => "gif",
        _ => "mp4",
    };
    let stem = opts
        .output_name
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("reaper-{}", chrono::Local::now().format("%Y%m%d-%H%M%S")));
    let out_path: PathBuf = dir.join(format!("{stem}.{ext}"));
    let args = build_nvenc_export_args(project, opts, &out_path);
    let out = Command::new("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("ffmpeg failed: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().last().unwrap_or("ffmpeg export failed").to_string());
    }
    let size = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    Ok(ExportResult {
        output_path: out_path.to_string_lossy().into_owned(),
        size_bytes: size,
        preset: opts.preset,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{BackdropConfig, FrameStyle, VideoTrimRange};

    #[test]
    fn builds_nvenc_args_with_trim_speed_and_studio_padding() {
        let proj = VideoProject {
            id: "vid-1".into(),
            title: "Demo".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: "/tmp/in.mp4".into(),
            telemetry_path: None,
            width: 1920,
            height: 1080,
            fps: 60,
            duration_ms: 10_000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle { padding: 48.0, ..FrameStyle::default() },
            trim: VideoTrimRange { start_ms: 1000, end_ms: 7000, cuts: vec![], speed: 1.5 },
            zooms: vec![],
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.0,
            telemetry: None,
        };
        let opts = ExportOptions {
            preset: ExportPreset::Sharp,
            fps: 60,
            max_height: Some(1080),
            output_name: Some("launch".into()),
        };
        let args = build_nvenc_export_args(&proj, &opts, Path::new("/tmp/launch.mp4"));
        assert!(args.contains(&"hevc_nvenc".to_string()));
        assert!(args.contains(&"1.000".to_string()));
        assert!(args.contains(&"6.000".to_string()));
        assert!(args.iter().any(|a| a.contains("setpts=PTS/1.500") && a.contains("pad=iw+96:ih+96:48:48")));
    }
}
