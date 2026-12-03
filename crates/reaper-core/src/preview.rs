//! The studio's playback file for takes with a camera: the screen with the camera packed
//! beside it in one video. The camera is laid on the screen clock by the same
//! `reaper_scene::camera_runs` the exporters use, so playback, seeking, cuts and speed ramps
//! show screen and camera from one decoded frame and the two can never drift apart.

use crate::export::PlannedRead;
use crate::project::{media_dir, validate_project_id, PreviewVideo, VideoProject};
use reaper_scene::{camera_runs, EditDecisionList, FramePlan};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;

/// The tallest screen the preview keeps (the proxy's limit).
const MAX_HEIGHT: u32 = 1080;
/// Widest frame every H.264 encoder and decoder Reaper uses accepts.
const MAX_WIDTH: u32 = 4096;
/// The camera panel is this share of the screen's height, at the camera's own aspect, so
/// the studio crops it exactly as the exporters crop the camera file.
const CAMERA_SHARE: f64 = 0.5;

fn even(v: f64) -> u32 {
    ((v / 2.0).floor() as u32 * 2).max(2)
}

/// Screen size and camera panel of a preview for a `width`×`height` recording with a
/// camera of `camera_aspect` (width / height).
pub fn preview_layout(width: u32, height: u32, camera_aspect: f64) -> PreviewVideo {
    let (w, h) = (f64::from(width.max(2)), f64::from(height.max(2)));
    let camera_aspect = if camera_aspect.is_finite() {
        camera_aspect.clamp(0.25, 4.0)
    } else {
        16.0 / 9.0
    };
    let mut sh = h.min(f64::from(MAX_HEIGHT));
    loop {
        let sw = even(w * sh / h);
        let ch = even(sh * CAMERA_SHARE);
        let cw = even(f64::from(ch) * camera_aspect);
        let total = sw + cw;
        if total <= MAX_WIDTH || sh <= 180.0 {
            let sh = even(sh);
            return PreviewVideo {
                path: String::new(),
                width: total,
                height: sh,
                screen: [0, 0, sw, sh],
                camera: [sw, 0, cw, ch],
            };
        }
        sh = (sh * f64::from(MAX_WIDTH) / f64::from(total)).floor();
    }
}

/// The ffmpeg inputs and filtergraph that pack `project`'s screen and camera at `fps`;
/// the graph ends in `[packed]`. Input 0 is the screen.
pub fn preview_graph(
    project: &VideoProject,
    camera_path: &str,
    layout: &PreviewVideo,
    fps: u32,
) -> (Vec<String>, String) {
    let mut args = vec!["-i".to_string(), project.video_path.clone()];
    let mut next_input = 1usize;
    let edl = EditDecisionList::build(0, project.duration_ms.max(1), &[], 1.0);
    let plan = FramePlan::new(&edl, fps);
    let runs = camera_runs(project.camera_sync.as_ref(), &plan);
    let [_, _, sw, sh] = layout.screen;
    let [cx, cy, cw, ch] = layout.camera;
    let mut graph = vec![format!(
        "[0:v]setpts=PTS-STARTPTS,fps={fps},scale={sw}:{sh}:flags=bicubic,format=yuv420p,pad={w}:{h}:0:0:black[base]",
        w = layout.width,
        h = layout.height,
    )];
    let mut cat = String::new();
    for (i, run) in runs.iter().enumerate() {
        let read = PlannedRead {
            at_s: run.camera_ms / 1000.0,
            speed: run.speed,
            frames: run.frames(),
            live: run.live,
        };
        graph.push(read.filter(
            &mut args,
            &mut next_input,
            camera_path,
            fps,
            &format!("c{i}"),
        ));
        cat.push_str(&format!("[c{i}]"));
    }
    graph.push(format!(
        "{cat}concat=n={}:v=1:a=0,scale={cw}:{ch}:force_original_aspect_ratio=decrease:flags=bicubic,pad={cw}:{ch}:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p[cam]",
        runs.len()
    ));
    graph.push(format!(
        "[base][cam]overlay={cx}:{cy}:eof_action=repeat:shortest=0:ts_sync_mode=nearest[packed]"
    ));
    (args, graph.join(";"))
}

enum Encoder {
    Nvenc,
    Vaapi(PathBuf, Option<&'static str>),
    X264,
}

/// Writes the packed preview for `project` next to its media; `None` without a camera.
pub fn build_preview_video(project: &VideoProject) -> Result<Option<PreviewVideo>, String> {
    build_preview_video_in(project, &media_dir())
}

fn build_preview_video_in(
    project: &VideoProject,
    dir: &Path,
) -> Result<Option<PreviewVideo>, String> {
    let Some(camera_path) = project
        .webcam_path
        .as_deref()
        .filter(|p| Path::new(p).is_file())
    else {
        return Ok(None);
    };
    let safe_id = validate_project_id(&project.id)?;
    let out = dir.join(format!("{safe_id}.preview.mp4"));
    let tmp = dir.join(format!(
        ".{safe_id}.preview-{}.mp4",
        uuid::Uuid::new_v4().simple()
    ));
    let camera_aspect = crate::capture::probe_video_metadata(Path::new(camera_path))
        .map_or(16.0 / 9.0, |(w, h, _)| {
            f64::from(w.max(1)) / f64::from(h.max(1))
        });
    let mut layout = preview_layout(project.width, project.height, camera_aspect);
    let fps = project.fps.clamp(24, 60);
    let (inputs, graph) = preview_graph(project, camera_path, &layout, fps);
    let mut encoders = vec![Encoder::Nvenc];
    if let Some((node, driver)) = crate::capture::find_vaapi_render_node() {
        encoders.push(Encoder::Vaapi(node, driver));
    }
    encoders.push(Encoder::X264);
    let mut last_err = String::from("no encoder ran");
    for encoder in encoders {
        let mut cmd = crate::capture::low_priority_ffmpeg();
        cmd.args(["-y", "-loglevel", "error"]);
        let (tail, codec): (&str, &[&str]) = match &encoder {
            Encoder::Nvenc => (
                "format=yuv420p",
                &["-c:v", "h264_nvenc", "-preset", "p1", "-cq", "23"],
            ),
            Encoder::Vaapi(node, driver) => {
                if let Some(driver) = driver {
                    cmd.env("LIBVA_DRIVER_NAME", driver);
                }
                cmd.arg("-vaapi_device").arg(node);
                ("format=nv12,hwupload", &["-c:v", "h264_vaapi", "-qp", "23"])
            }
            Encoder::X264 => (
                "format=yuv420p",
                &["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"],
            ),
        };
        let status = cmd
            .args(&inputs)
            .arg("-filter_complex")
            .arg(format!("{graph};[packed]{tail}[v]"))
            .args(["-map", "[v]", "-map", "0:a?"])
            .args(codec)
            .args([
                "-g",
                "30",
                "-movflags",
                "+faststart",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
            ])
            .arg(&tmp)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .output();
        match status {
            Ok(o) if o.status.success() && tmp.is_file() => {
                fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
                layout.path = out.to_string_lossy().into_owned();
                return Ok(Some(layout));
            }
            Ok(o) => {
                last_err = String::from_utf8_lossy(&o.stderr)
                    .lines()
                    .last()
                    .unwrap_or("ffmpeg failed")
                    .to_string();
            }
            Err(e) => last_err = e.to_string(),
        }
        let _ = fs::remove_file(&tmp);
    }
    Err(format!("could not build the preview: {last_err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn ffmpeg(args: &[&str]) {
        let ok = Command::new("ffmpeg")
            .args(["-y", "-loglevel", "error"])
            .args(args)
            .status()
            .is_ok_and(|s| s.success());
        assert!(ok, "ffmpeg {args:?}");
    }

    /// Luma blocks spelling the frame's own millisecond, `bits` cells laid out by `cell`.
    fn time_code(cell: &str, bits: u32, inside: &str) -> String {
        let ms = "floor(T*1000+0.5)";
        let code = (0..bits)
            .map(|b| format!("eq({cell},{b})*mod(floor({ms}/{}),2)", 1u32 << b))
            .collect::<Vec<_>>()
            .join("+");
        format!("geq=lum='if({inside},if({code},235,16),110)':cb=128:cr=128")
    }

    #[test]
    fn packed_preview_shows_the_camera_frame_the_clock_map_names_on_every_frame() {
        let dir = std::env::temp_dir().join(format!("reaper-preview-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let screen = dir.join("s.mp4");
        let camera = dir.join("s.cam.mp4");
        let screen_code = time_code("floor(X*14/W)", 14, "lt(Y,H/8)");
        ffmpeg(&[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=448x252:r=60:d=4",
            "-vf",
            &screen_code,
            "-c:v",
            "libx264",
            "-crf",
            "12",
            "-g",
            "30",
            "-pix_fmt",
            "yuv420p",
            screen.to_str().unwrap(),
        ]);
        let cam_code = time_code(
            "(floor((Y-H/4)*8/H)*4+floor((X-W/4)*8/W))",
            16,
            "between(X,W/4,W*3/4-1)*between(Y,H/4,H*3/4-1)",
        );
        ffmpeg(&[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=160x160:r=30:d=3.2",
            "-vf",
            &cam_code,
            "-c:v",
            "libx264",
            "-crf",
            "12",
            "-g",
            "15",
            "-pix_fmt",
            "yuv420p",
            camera.to_str().unwrap(),
        ]);
        let segments = [(300.0, 0.0, 1200.0), (2051.5, 1200.0, 1900.0)];
        let raw = serde_json::json!({
            "kind": "video", "id": "packed", "revision": 0, "title": "packed",
            "created_at": "2026-12-03T00:00:00Z", "video_path": screen,
            "webcam_path": camera, "telemetry_path": null, "width": 448, "height": 252,
            "fps": 60, "duration_ms": 4000,
            "camera_sync": {"version": 1, "segments": segments.iter().map(|(s, c, d)|
                serde_json::json!({"screen_ms": s, "camera_ms": c, "duration_ms": d})).collect::<Vec<_>>(),
                "pauses": [{"screen_ms": 1500.0, "paused_ms": 551.5}]},
            "backdrop": {"kind": "solid", "preset_id": "custom", "color_a": "#000000",
                "color_b": "#000000", "color_c": "#000000", "angle": 0},
            "frame": {"padding": 0.0, "radius": 0.0, "shadow": 0.0, "inset": 0.0,
                "aspect": "auto", "browser_bar": false},
            "trim": {"start_ms": 0, "end_ms": 4000, "cuts": [], "speed": 1.0},
            "zooms": [], "smooth_cursor": false, "click_ripples": false,
            "show_keystrokes": false, "cursor_scale": 1.0, "cursor_baked_in": true,
            "webcam": {"enabled": true}, "audio_tracks": [],
        });
        let project: VideoProject = serde_json::from_value(raw).unwrap();
        let built = build_preview_video_in(&project, &dir).unwrap().unwrap();
        let (w, h) = (built.width as usize, built.height as usize);
        let frames = Command::new("ffmpeg")
            .args([
                "-loglevel",
                "error",
                "-i",
                &built.path,
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap()
            .stdout;
        let _ = fs::remove_dir_all(&dir);
        let [sx, sy, sw, sh] = built.screen.map(f64::from);
        let [cx, cy, cw, ch] = built.camera.map(f64::from);
        let (mut scored, mut exact) = (0, 0);
        for f in frames.chunks_exact(w * h) {
            let px = |x: f64, y: f64| f[y as usize * w + x as usize] > 128;
            let screen_ms = (0..14).fold(0u32, |v, b| {
                v | u32::from(px(sx + (f64::from(b) + 0.5) * sw / 14.0, sy + sh / 16.0)) << b
            });
            let cam_ms = (0..16).fold(0u32, |v, b| {
                let (r, c) = (f64::from(b / 4), f64::from(b % 4));
                v | u32::from(px(
                    cx + cw / 4.0 + (c + 0.5) * cw / 8.0,
                    cy + ch / 4.0 + (r + 0.5) * ch / 8.0,
                )) << b
            });
            let t = (f64::from(screen_ms) * 0.06).round() / 0.06;
            let Some(ideal) = segments
                .iter()
                .find_map(|&(s, c, d)| (t >= s + 20.0 && t < s + d - 20.0).then_some(c + t - s))
            else {
                continue;
            };
            let want = ((ideal * 0.03 + 1e-6).floor() / 0.03).round();
            let off = (f64::from(cam_ms) - want).abs();
            assert!(
                off <= 34.0,
                "screen {screen_ms} ms shows camera {cam_ms} ms, map says {want}"
            );
            scored += 1;
            exact += usize::from(off <= 1.0);
        }
        assert!(scored > 120, "only {scored} live frames decoded");
        assert!(
            exact * 100 >= scored * 98,
            "{exact} of {scored} frames exact"
        );
    }

    #[test]
    fn layout_packs_the_camera_beside_the_screen_within_encoder_limits() {
        let l = preview_layout(1920, 1080, 16.0 / 9.0);
        assert_eq!((l.width, l.height), (2880, 1080));
        assert_eq!(l.screen, [0, 0, 1920, 1080]);
        assert_eq!(l.camera, [1920, 0, 960, 540]);

        let l = preview_layout(2560, 1440, 4.0 / 3.0);
        assert_eq!(l.screen, [0, 0, 1920, 1080]);
        assert_eq!(l.camera, [1920, 0, 720, 540]);

        for (w, h) in [(5120, 1440), (7680, 2160), (1080, 1920), (640, 360)] {
            let l = preview_layout(w, h, 16.0 / 9.0);
            assert!(l.width <= MAX_WIDTH, "{w}x{h} -> {}", l.width);
            assert_eq!(l.width, l.screen[2] + l.camera[2]);
            assert!(l.camera[3] <= l.height);
            let aspect = f64::from(l.screen[2]) / f64::from(l.screen[3]);
            assert!(
                (aspect - f64::from(w) / f64::from(h)).abs() < 0.02,
                "{w}x{h}"
            );
            assert!(l.screen.iter().chain(&l.camera).all(|v| v % 2 == 0));
        }
    }
}
