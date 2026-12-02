use anyhow::{bail, ensure, Context, Result};
use reaper_core::project::{MonitorSwitch, MonitorTrack, ReaperProject, VideoProject};
use reaper_render::{
    active_keystroke, parse_hex_rgb, per_output_frame, BackdropKind, FrameRenderParams,
    GpuCompositor, RgbaFrame, WebcamFrame,
};
use reaper_scene::{
    evaluate_frame, CameraPath, CursorTrack, EditDecisionList, SceneCursorSample, SceneZoom,
};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// A per-job scratch file (process id, clock and sequence in the name), removed however the job ends.
struct TempFile(PathBuf);

impl TempFile {
    fn unique(stem: &str, ext: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        Self(
            std::env::temp_dir().join(format!("{stem}-{}-{nanos}-{seq}.{ext}", std::process::id())),
        )
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// The studio mix already follows the EDL and speed; pad or trim it to exactly
/// the video's length so neither stream ends early and the encoder reads every frame.
fn audio_filter(duration_s: f64) -> String {
    format!("apad=whole_dur={duration_s:.6},atrim=end={duration_s:.6}")
}

/// Output frame size: the recording, scaled down (even sides) to `max_height` when taller.
fn frame_size(width: u32, height: u32, max_height: Option<u32>) -> (u32, u32) {
    let mut w = width.max(320);
    let mut h = height.max(180);
    if let Some(max_h) = max_height.filter(|&m| m >= 240 && h > m) {
        let ratio = f64::from(max_h) / f64::from(h);
        w = ((f64::from(w) * ratio).round() as u32 / 2) * 2;
        h = (max_h / 2) * 2;
    }
    ((w & !1).max(2), (h & !1).max(2))
}

/// Output frames for `kept_ms` of source at `source_fps` (rounded once, so cuts never drift).
fn frames_for(kept_ms: u64, source_fps: f64) -> u64 {
    (kept_ms as f64 * source_fps / 1000.0).ceil() as u64
}

#[derive(Default)]
struct DecodedFrame {
    width: u32,
    height: u32,
    pixels: Vec<u8>,
}

impl DecodedFrame {
    fn image(&self) -> RgbaFrame<'_> {
        RgbaFrame {
            width: self.width,
            height: self.height,
            pixels: &self.pixels,
        }
    }
}

struct SegmentDecoder {
    process: Child,
    output: BufReader<ChildStdout>,
}

impl SegmentDecoder {
    fn open(
        path: &Path,
        first_source_ms: f64,
        source_fps: f64,
        frames: u64,
        size: Option<(u32, u32)>,
    ) -> Result<Self> {
        // Let the fps filter see the preceding keyframe so a low-rate webcam still
        // shows the frame held at the cut. Both streams sample the same source clock.
        let mut filter =
            format!("tpad=stop_mode=clone:stop=-1,fps={source_fps:.9}:start_time=0:round=up");
        if let Some((w, h)) = size {
            filter.push_str(&format!(",scale={w}:{h}"));
        }
        let mut process = Command::new("ffmpeg")
            .args([
                "-loglevel",
                "error",
                "-ss",
                &format!("{:.9}", first_source_ms / 1000.0),
                "-noaccurate_seek",
                "-i",
            ])
            .arg(path)
            .args([
                "-map",
                "0:v:0",
                "-vf",
                &filter,
                "-frames:v",
                &frames.to_string(),
                "-c:v",
                "pam",
                "-threads:v",
                "1",
                "-pix_fmt",
                "rgba",
                "-f",
                "image2pipe",
                "pipe:1",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .with_context(|| format!("starting video decoder for {}", path.display()))?;
        let output = BufReader::new(process.stdout.take().context("missing decoder output")?);
        Ok(Self { process, output })
    }

    fn read_frame(&mut self, frame: &mut DecodedFrame) -> Result<bool> {
        // PAM carries native (including autorotated) dimensions with each RGBA image.
        let mut line = String::new();
        if self.output.read_line(&mut line)? == 0 {
            ensure!(
                self.process.wait()?.success(),
                "ffmpeg video decoder failed"
            );
            return Ok(false);
        }
        ensure!(line.trim_end() == "P7", "invalid decoder image header");
        let (mut width, mut height, mut depth) = (0u32, 0u32, 0u32);
        loop {
            line.clear();
            ensure!(
                self.output.read_line(&mut line)? > 0,
                "incomplete decoder image header"
            );
            let field = line.trim_end();
            if field == "ENDHDR" {
                break;
            }
            if let Some((name, value)) = field.split_once(' ') {
                match name {
                    "WIDTH" => width = value.parse()?,
                    "HEIGHT" => height = value.parse()?,
                    "DEPTH" => depth = value.parse()?,
                    _ => (),
                }
            }
        }
        ensure!(
            depth == 4 && width > 0 && height > 0,
            "invalid RGBA frame dimensions"
        );
        let bytes = usize::try_from(u64::from(width) * u64::from(height))?
            .checked_mul(4)
            .context("oversized decoder frame")?;
        frame.pixels.resize(bytes, 0);
        self.output
            .read_exact(&mut frame.pixels)
            .context("incomplete decoded RGBA frame")?;
        frame.width = width;
        frame.height = height;
        Ok(true)
    }
}

impl Drop for SegmentDecoder {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum MonitorFrameState {
    Single(usize),
    Transition {
        from_idx: usize,
        to_idx: usize,
        progress: f32,
        dx: f32,
        dy: f32,
    },
}

fn evaluate_monitor_state(
    tracks: &[MonitorTrack],
    switches: &[MonitorSwitch],
    transition_ms: u64,
    source_t_ms: f64,
) -> MonitorFrameState {
    if tracks.is_empty() {
        return MonitorFrameState::Single(0);
    }
    let find_idx = |name: &str| tracks.iter().position(|t| t.name == name);
    let dur = (transition_ms.max(1)) as f64;
    let mut active_idx = switches
        .first()
        .and_then(|sw| find_idx(&sw.from_monitor))
        .unwrap_or(0);
    for sw in switches {
        let sw_t = sw.t_ms as f64;
        if source_t_ms < sw_t {
            break;
        }
        let from_idx = find_idx(&sw.from_monitor).unwrap_or(active_idx);
        let to_idx = find_idx(&sw.to_monitor).unwrap_or(active_idx);
        if source_t_ms < sw_t + dur && from_idx != to_idx {
            let linear = ((source_t_ms - sw_t) / dur).clamp(0.0, 1.0);
            let eased = (1.0 - (1.0 - linear).powi(3)) as f32;
            let from_t = &tracks[from_idx];
            let to_t = &tracks[to_idx];
            let vx = (to_t.x as f32 + to_t.width as f32 * 0.5)
                - (from_t.x as f32 + from_t.width as f32 * 0.5);
            let vy = (to_t.y as f32 + to_t.height as f32 * 0.5)
                - (from_t.y as f32 + from_t.height as f32 * 0.5);
            let mag = (vx * vx + vy * vy).sqrt();
            let (dx, dy) = if mag > 1.0 {
                (vx / mag, vy / mag)
            } else {
                (1.0, 0.0)
            };
            return MonitorFrameState::Transition {
                from_idx,
                to_idx,
                progress: eased,
                dx,
                dy,
            };
        }
        active_idx = to_idx;
    }
    MonitorFrameState::Single(active_idx)
}

#[allow(clippy::too_many_arguments)]
fn blend_slide_crossfade(
    from_px: &[u8],
    to_px: &[u8],
    width: u32,
    height: u32,
    progress: f32,
    dx: f32,
    dy: f32,
    out: &mut Vec<u8>,
) {
    let w = width as usize;
    let h = height as usize;
    let len = w.saturating_mul(h).saturating_mul(4);
    if from_px.len() < len || to_px.len() < len {
        return;
    }
    out.resize(len, 0);
    let p = progress.clamp(0.0, 1.0);
    let shift_x_from = (-dx * p * (w as f32) * 0.14).round() as i32;
    let shift_y_from = (-dy * p * (h as f32) * 0.14).round() as i32;
    let shift_x_to = (dx * (1.0 - p) * (w as f32) * 0.14).round() as i32;
    let shift_y_to = (dy * (1.0 - p) * (h as f32) * 0.14).round() as i32;
    let w_i = w as i32;
    let h_i = h as i32;
    let inv = 1.0 - p;

    for y in 0..h_i {
        let fy = (y - shift_y_from).clamp(0, h_i - 1) as usize;
        let ty = (y - shift_y_to).clamp(0, h_i - 1) as usize;
        let row_out = (y as usize) * w * 4;
        let row_from = fy * w * 4;
        let row_to = ty * w * 4;
        for x in 0..w_i {
            let fx = (x - shift_x_from).clamp(0, w_i - 1) as usize;
            let tx = (x - shift_x_to).clamp(0, w_i - 1) as usize;
            let oi = row_out + (x as usize) * 4;
            let fi = row_from + fx * 4;
            let ti = row_to + tx * 4;
            out[oi] = (f32::from(from_px[fi]) * inv + f32::from(to_px[ti]) * p).round() as u8;
            out[oi + 1] =
                (f32::from(from_px[fi + 1]) * inv + f32::from(to_px[ti + 1]) * p).round() as u8;
            out[oi + 2] =
                (f32::from(from_px[fi + 2]) * inv + f32::from(to_px[ti + 2]) * p).round() as u8;
            out[oi + 3] = 255;
        }
    }
}

fn render_video_gpu(
    proj: &VideoProject,
    out_path: &Path,
    preset: &str,
    fps: u32,
    max_height: Option<u32>,
) -> Result<()> {
    let fps = fps.clamp(24, 120);
    let pad = (proj.frame.padding.round().clamp(0.0, 180.0) as u32) & !1;
    let (src_w, src_h) = frame_size(proj.width, proj.height, max_height);
    let out_w = (src_w + pad * 2) & !1;
    let out_h = (src_h + pad * 2) & !1;

    let edl = EditDecisionList::build(
        proj.trim.start_ms,
        proj.trim.end_ms,
        &proj.trim.cuts,
        proj.trim.speed,
    );
    if edl.segments_ms.is_empty() || edl.output_duration_ms == 0 {
        bail!("empty timeline: all segments were cut");
    }

    let zooms: Vec<SceneZoom> = proj
        .zooms
        .iter()
        .map(|z| SceneZoom {
            id: z.id.clone(),
            start_ms: z.start_ms,
            end_ms: z.end_ms,
            target_x: z.target_x,
            target_y: z.target_y,
            scale: z.scale,
            easing: format!("{:?}", z.easing).to_lowercase(),
        })
        .collect();
    let camera_path = CameraPath::new(&zooms);

    let samples: Vec<SceneCursorSample> = proj
        .telemetry
        .as_ref()
        .map(|t| {
            t.samples
                .iter()
                .map(|s| SceneCursorSample {
                    t_ms: s.t_ms,
                    x: s.x,
                    y: s.y,
                    clicked: s.clicked,
                })
                .collect()
        })
        .unwrap_or_default();
    let cursor = CursorTrack::new(samples);

    let source_fps = f64::from(fps) / edl.speed;
    let kept_total_ms: u64 = edl.segments_ms.iter().map(|&(a, b)| b - a).sum();
    let total_frames = frames_for(kept_total_ms, source_fps);
    let duration_s = total_frames as f64 / f64::from(fps);

    // Render deterministic studio audio mix first (100% WYSIWYG with preview-mix.opus)
    let tmp_audio = TempFile::unique("reaper-render-audio", "opus");
    let has_audio = reaper_audio::render_studio_mix_with_tracks(
        Path::new(&proj.video_path),
        &edl,
        &proj.audio_mix,
        &proj.audio_tracks,
        &tmp_audio.0,
    )
    .is_ok();

    let mut comp = GpuCompositor::new(out_w, out_h)?;
    eprintln!(
        "reaper-render: compositing {}x{}@{}fps on {}",
        out_w,
        out_h,
        fps,
        comp.adapter_name()
    );

    // Spawn hardware encoder (hevc_nvenc 4:4:4 or h264_nvenc for share) with BT.709 limited tags
    let (vcodec, pixfmt) = match preset {
        "share" => ("h264_nvenc", "yuv420p"),
        "showcase" => ("av1_nvenc", "yuv420p"),
        _ => ("hevc_nvenc", "yuv444p"),
    };
    let mut enc_cmd = Command::new("ffmpeg");
    enc_cmd.args([
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        &format!("{out_w}x{out_h}"),
        "-r",
        &fps.to_string(),
        "-i",
        "pipe:0",
    ]);
    if has_audio {
        enc_cmd.arg("-i").arg(&tmp_audio.0);
    }
    enc_cmd.args([
        "-map",
        "0:v:0",
        "-c:v",
        vcodec,
        "-preset",
        "p4",
        "-cq",
        "18",
        "-pix_fmt",
        pixfmt,
        "-colorspace",
        "bt709",
        "-color_trc",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_range",
        "tv",
        "-movflags",
        "+faststart",
    ]);
    if has_audio {
        enc_cmd
            .args(["-map", "1:a:0", "-af"])
            .arg(audio_filter(duration_s))
            .args(["-c:a", "aac", "-b:a", "192k"]);
    }
    let mut encoder = enc_cmd
        .arg(out_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit())
        .spawn()
        .context("failed to spawn ffmpeg GPU encoder")?;

    let mut enc_in = encoder
        .stdin
        .take()
        .context("failed to open ffmpeg encoder stdin")?;

    // Decode source frames cleanly per kept EDL segment
    let color_a = parse_hex_rgb(&proj.backdrop.color_a);
    let color_b = parse_hex_rgb(&proj.backdrop.color_b);
    let color_c = parse_hex_rgb(&proj.backdrop.color_c);
    let webcam_path = proj
        .webcam_path
        .as_deref()
        .map(Path::new)
        .filter(|path| proj.webcam.enabled && path.is_file());
    let fade_ms = if matches!(proj.transition.as_str(), "fade" | "dissolve") {
        ((proj.trim.end_ms - proj.trim.start_ms) as f64 * 0.18).min(360.0)
    } else {
        0.0
    };
    let keys = proj
        .telemetry
        .as_ref()
        .filter(|_| proj.show_keystrokes)
        .map(|t| t.keystrokes.as_slice())
        .unwrap_or_default();
    let multi_monitor = proj.monitor_tracks.len() > 1
        && !proj.monitor_switches.is_empty()
        && proj
            .monitor_tracks
            .iter()
            .all(|t| Path::new(&t.video_path).is_file());
    let mut screen = DecodedFrame::default();
    let mut monitor_frames: Vec<DecodedFrame> = if multi_monitor {
        proj.monitor_tracks
            .iter()
            .map(|_| DecodedFrame::default())
            .collect()
    } else {
        Vec::new()
    };
    let mut blended_screen = Vec::<u8>::new();
    let mut camera = DecodedFrame::default();
    let mut kept_ms = 0;
    let mut out_frame_idx = 0u64;
    let backdrop_kind = BackdropKind::parse(&proj.backdrop.kind);
    for &(start, end) in &edl.segments_ms {
        let segment_offset_ms = kept_ms as f64;
        kept_ms += end - start;
        // Round cumulative endpoints once so sub-frame cuts cannot accumulate drift.
        let end_frame = frames_for(kept_ms, source_fps);
        let count = end_frame - out_frame_idx;
        if count == 0 {
            continue;
        }
        let local_ms =
            |index: u64| (index as f64 * 1000.0 / source_fps - segment_offset_ms).max(0.0);
        let first_ms = start as f64 + local_ms(out_frame_idx);
        let mut video = if multi_monitor {
            None
        } else {
            Some(SegmentDecoder::open(
                Path::new(&proj.video_path),
                first_ms,
                source_fps,
                count,
                Some((src_w, src_h)),
            )?)
        };
        let mut monitor_decoders: Vec<SegmentDecoder> = if multi_monitor {
            let mut decs = Vec::with_capacity(proj.monitor_tracks.len());
            for track in &proj.monitor_tracks {
                decs.push(SegmentDecoder::open(
                    Path::new(&track.video_path),
                    first_ms,
                    source_fps,
                    count,
                    Some((src_w, src_h)),
                )?);
            }
            decs
        } else {
            Vec::new()
        };
        let mut webcam = webcam_path
            .map(|path| SegmentDecoder::open(path, first_ms, source_fps, count, None))
            .transpose()?;
        // At an exact cut the frame belongs to the incoming half-open segment.
        let segment = EditDecisionList {
            segments_ms: vec![(start, end)],
            speed: edl.speed,
            output_duration_ms: edl.output_duration_ms,
        };
        while out_frame_idx < end_frame {
            if let Some(decoder) = &mut video {
                ensure!(
                    decoder.read_frame(&mut screen)?,
                    "source has no video frame at {first_ms} ms"
                );
            } else {
                for (dec, buf) in monitor_decoders.iter_mut().zip(monitor_frames.iter_mut()) {
                    ensure!(
                        dec.read_frame(buf)?,
                        "monitor track has no video frame at {first_ms} ms"
                    );
                }
            }
            if let Some(decoder) = &mut webcam {
                if !decoder.read_frame(&mut camera)? {
                    webcam = None;
                }
            }
            let ev = evaluate_frame(
                &segment,
                &camera_path,
                &cursor,
                proj.smooth_cursor,
                local_ms(out_frame_idx) / edl.speed,
            );
            let params = FrameRenderParams {
                out_width: out_w,
                out_height: out_h,
                padding: pad as f32,
                radius: proj.frame.radius as f32,
                shadow: proj.frame.shadow as f32,
                backdrop_kind,
                halftone: proj.backdrop.halftone,
                grad_angle_deg: proj.backdrop.angle as f32,
                color_a,
                color_b,
                color_c,
                scale: ev.scale as f32,
                center_x: ev.center_x as f32,
                center_y: ev.center_y as f32,
                vel_x_uv: per_output_frame(ev.vel_x, edl.speed, fps),
                vel_y_uv: per_output_frame(ev.vel_y, edl.speed, fps),
                vel_scale: per_output_frame(ev.vel_scale, edl.speed, fps),
                cursor_x: ev.cursor_x as f32,
                cursor_y: ev.cursor_y as f32,
                cursor_scale: proj.cursor_scale as f32,
                cursor_click_scale: ev.cursor_click_scale as f32,
                cursor_opacity: ev.cursor_opacity as f32,
                draw_cursor: !proj.cursor_baked_in && !cursor.is_empty(),
                ripple_progress: ev
                    .ripple_progress
                    .filter(|_| proj.click_ripples)
                    .map(|r| r as f32),
                frame_index: out_frame_idx as u32,
                scene_alpha: if fade_ms > 10.0 {
                    ((ev.source_t_ms - proj.trim.start_ms as f64)
                        .min(proj.trim.end_ms as f64 - ev.source_t_ms)
                        / fade_ms)
                        .clamp(0.0, 1.0) as f32
                } else {
                    1.0
                },
                webcam: (camera.width > 0).then(|| WebcamFrame {
                    image: camera.image(),
                    config: &proj.webcam,
                }),
                hud: active_keystroke(keys, ev.source_t_ms),
            };
            let (frame_pixels, frame_w, frame_h): (&[u8], u32, u32) = if multi_monitor {
                match evaluate_monitor_state(
                    &proj.monitor_tracks,
                    &proj.monitor_switches,
                    proj.monitor_transition_ms,
                    ev.source_t_ms,
                ) {
                    MonitorFrameState::Single(idx) => {
                        let f = &monitor_frames[idx.min(monitor_frames.len() - 1)];
                        (&f.pixels, f.width, f.height)
                    }
                    MonitorFrameState::Transition {
                        from_idx,
                        to_idx,
                        progress,
                        dx,
                        dy,
                    } => {
                        let fa = &monitor_frames[from_idx.min(monitor_frames.len() - 1)];
                        let fb = &monitor_frames[to_idx.min(monitor_frames.len() - 1)];
                        blend_slide_crossfade(
                            &fa.pixels,
                            &fb.pixels,
                            fa.width,
                            fa.height,
                            progress,
                            dx,
                            dy,
                            &mut blended_screen,
                        );
                        (&blended_screen, fa.width, fa.height)
                    }
                }
            } else {
                (&screen.pixels, screen.width, screen.height)
            };
            let rendered = comp.render_frame_rgba(frame_pixels, frame_w, frame_h, &params)?;
            if let Err(err) = enc_in.write_all(&rendered) {
                drop(enc_in);
                let st = encoder.wait()?;
                bail!(
                    "encoder stopped reading at frame {out_frame_idx} of {total_frames} ({st}): {err}"
                );
            }
            out_frame_idx += 1;
        }
    }
    ensure!(
        out_frame_idx == total_frames,
        "rendered {out_frame_idx} frames, expected {total_frames}"
    );

    drop(enc_in);
    let st = encoder.wait()?;
    if !st.success() {
        bail!("GPU export encoder failed ({st})");
    }
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: reaper-render <project.json> <output.mp4> [preset] [fps] [max_height]");
        std::process::exit(2);
    }
    let proj_path = PathBuf::from(&args[1]);
    let out_path = PathBuf::from(&args[2]);
    let preset = args.get(3).map(String::as_str).unwrap_or("sharp");
    let fps: u32 = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(60);
    let max_height: Option<u32> = args.get(5).and_then(|s| s.parse().ok()).filter(|&h| h > 0);

    let raw = fs::read_to_string(&proj_path).context("failed to read project json")?;
    let proj: VideoProject = match serde_json::from_str::<ReaperProject>(&raw) {
        Ok(ReaperProject::Video(v)) => v,
        Ok(_) => bail!("project is not a video project"),
        Err(_) => serde_json::from_str::<VideoProject>(&raw)
            .context("failed to parse VideoProject json")?,
    };

    render_video_gpu(&proj, &out_path, preset, fps, max_height)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_is_held_to_the_video_length() {
        assert_eq!(
            audio_filter(10.0),
            "apad=whole_dur=10.000000,atrim=end=10.000000"
        );
    }

    #[test]
    fn frame_count_follows_speed() {
        let fps = 60.0;
        assert_eq!(frames_for(5_000, fps / 0.5), 600);
        assert_eq!(frames_for(5_000, fps / 1.0), 300);
        assert_eq!(frames_for(5_000, fps / 2.0), 150);
    }

    #[test]
    fn max_height_scales_to_even_sides() {
        assert_eq!(frame_size(2560, 1440, Some(720)), (1280, 720));
        assert_eq!(frame_size(1919, 1081, None), (1918, 1080));
        assert_eq!(frame_size(1280, 720, Some(1080)), (1280, 720));
        assert_eq!(frame_size(1280, 720, Some(100)), (1280, 720));
        assert_eq!(frame_size(1366, 768, Some(481)), (856, 480));
    }

    #[test]
    fn temp_files_are_unique_per_job() {
        let a = TempFile::unique("reaper-render-audio", "opus");
        let b = TempFile::unique("reaper-render-audio", "opus");
        assert_ne!(a.0, b.0);
        assert!(a
            .0
            .to_string_lossy()
            .contains(&std::process::id().to_string()));
    }

    #[test]
    fn monitor_transition_slides_along_physical_layout() {
        let tracks = vec![
            MonitorTrack {
                name: "eDP-1".into(),
                x: 0,
                y: 0,
                width: 2560,
                height: 1440,
                video_path: "/tmp/a.mp4".into(),
                proxy_path: None,
            },
            MonitorTrack {
                name: "DP-3".into(),
                x: 2560,
                y: 0,
                width: 2560,
                height: 1440,
                video_path: "/tmp/b.mp4".into(),
                proxy_path: None,
            },
        ];
        let switches = vec![MonitorSwitch {
            t_ms: 1000,
            from_monitor: "eDP-1".into(),
            to_monitor: "DP-3".into(),
        }];
        assert_eq!(
            evaluate_monitor_state(&tracks, &switches, 320, 500.0),
            MonitorFrameState::Single(0)
        );
        let state = evaluate_monitor_state(&tracks, &switches, 320, 1160.0);
        assert!(matches!(state, MonitorFrameState::Transition { .. }));
        if let MonitorFrameState::Transition {
            from_idx,
            to_idx,
            progress,
            dx,
            dy,
        } = state
        {
            assert_eq!(from_idx, 0);
            assert_eq!(to_idx, 1);
            assert!(progress > 0.5 && progress < 1.0);
            assert!((dx - 1.0).abs() < 1e-4);
            assert!(dy.abs() < 1e-4);
        }
        assert_eq!(
            evaluate_monitor_state(&tracks, &switches, 320, 1400.0),
            MonitorFrameState::Single(1)
        );

        let red = [200u8, 0, 0, 255].repeat(16);
        let blue = [0u8, 0, 200, 255].repeat(16);
        let mut out = Vec::new();
        blend_slide_crossfade(&red, &blue, 4, 4, 0.5, 1.0, 0.0, &mut out);
        assert_eq!(out.len(), 64);
        assert_eq!(out[0], 100);
        assert_eq!(out[2], 100);
        assert_eq!(out[3], 255);
    }
}
