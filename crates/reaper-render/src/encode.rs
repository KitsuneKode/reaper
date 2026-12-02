use anyhow::{bail, ensure, Context, Result};
use std::ffi::OsString;
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};

use crate::TempFile;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Encoder {
    Nvenc(&'static str),
    Vaapi(&'static str),
    Qsv(&'static str),
    X264,
    X265,
    SvtAv1,
    Gif,
}

impl Encoder {
    fn codec(self) -> &'static str {
        match self {
            Self::Nvenc(codec) | Self::Vaapi(codec) | Self::Qsv(codec) => codec,
            Self::X264 => "libx264",
            Self::X265 => "libx265",
            Self::SvtAv1 => "libsvtav1",
            Self::Gif => "ffv1",
        }
    }

    fn uses_render_node(self) -> bool {
        matches!(self, Self::Vaapi(_) | Self::Qsv(_))
    }
}

fn candidates(preset: &str) -> Result<&'static [Encoder]> {
    use Encoder::{Gif, Nvenc, Qsv, SvtAv1, Vaapi, X264, X265};
    let encoders: &[_] = match preset {
        "share" => &[
            Nvenc("h264_nvenc"),
            Vaapi("h264_vaapi"),
            Qsv("h264_qsv"),
            X264,
        ],
        "sharp" => &[
            Nvenc("hevc_nvenc"),
            Vaapi("hevc_vaapi"),
            Qsv("hevc_qsv"),
            X265,
            X264,
        ],
        "showcase" => &[
            Nvenc("av1_nvenc"),
            Vaapi("av1_vaapi"),
            SvtAv1,
            Nvenc("h264_nvenc"),
            Vaapi("h264_vaapi"),
            Qsv("h264_qsv"),
            X264,
        ],
        "gif" => &[Gif],
        _ => bail!("unknown export preset: {preset}"),
    };
    Ok(encoders)
}

#[derive(Debug, PartialEq, Eq)]
struct Selection {
    encoder: Encoder,
    device: Option<PathBuf>,
}

impl Selection {
    fn command(&self) -> Command {
        let mut cmd = ffmpeg();
        let device_option = |kind: &str, name: &str| -> OsString {
            let mut option = OsString::from(format!("{kind}={name}"));
            if let Some(path) = &self.device {
                option.push(":");
                option.push(path);
            }
            option
        };
        match self.encoder {
            Encoder::Vaapi(_) => {
                cmd.arg("-init_hw_device")
                    .arg(device_option("vaapi", "encode"))
                    .args(["-filter_hw_device", "encode"]);
            }
            Encoder::Qsv(_) if self.device.is_some() => {
                cmd.arg("-init_hw_device")
                    .arg(device_option("vaapi", "va"))
                    .args([
                        "-init_hw_device",
                        "qsv=encode@va",
                        "-filter_hw_device",
                        "encode",
                    ]);
            }
            Encoder::Qsv(_) => {
                cmd.args([
                    "-init_hw_device",
                    "qsv=encode:hw",
                    "-filter_hw_device",
                    "encode",
                ]);
            }
            _ => {}
        }
        cmd
    }

    fn video_options(&self, cmd: &mut Command) {
        let codec = self.encoder.codec();
        cmd.args(["-map", "0:v:0", "-c:v", codec]);
        let quality = match self.encoder {
            Encoder::Nvenc(_) => &["-preset", "p4", "-rc", "vbr", "-cq", "18", "-b:v", "0"][..],
            Encoder::Vaapi(_) => &["-global_quality", "20"],
            Encoder::Qsv(_) => &["-preset", "medium", "-global_quality", "20"],
            Encoder::X264 => &["-preset", "fast", "-crf", "18"],
            Encoder::X265 => &[
                "-preset",
                "fast",
                "-crf",
                "18",
                "-x265-params",
                "log-level=error",
            ],
            Encoder::SvtAv1 => &["-preset", "8", "-crf", "22"],
            Encoder::Gif => {
                cmd.args(["-pix_fmt", "bgra", "-f", "nut"]);
                return;
            }
        };
        cmd.args(quality);

        let conversion = "scale=out_color_matrix=bt709:out_range=limited";
        let filter = match self.encoder {
            Encoder::Vaapi(_) => format!("{conversion},format=nv12,hwupload"),
            Encoder::Qsv(_) => format!("{conversion},format=nv12,hwupload=extra_hw_frames=64"),
            _ => {
                cmd.args(["-pix_fmt", "yuv420p"]);
                format!("{conversion},format=yuv420p")
            }
        };
        cmd.arg("-vf").arg(filter).args([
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
            "-f",
            "mp4",
        ]);
        if codec.starts_with("hevc_") || self.encoder == Encoder::X265 {
            cmd.args(["-tag:v", "hvc1"]);
        }
    }

    fn probe(&self, size: (u32, u32), fps: u32) -> Result<()> {
        let out = TempFile::unique("reaper-encoder-probe", "mp4")?;
        let mut cmd = self.command();
        cmd.args(["-f", "lavfi", "-i"])
            .arg(format!(
                "color=c=gray:s={}x{}:r={fps},format=rgba",
                size.0, size.1
            ))
            .args(["-frames:v", "2"]);
        self.video_options(&mut cmd);
        let result = cmd
            .arg(&out.path)
            .stdin(Stdio::null())
            .output()
            .context("starting FFmpeg encoder probe")?;
        ensure!(
            result.status.success(),
            "{}: {}",
            self.encoder.codec(),
            String::from_utf8_lossy(&result.stderr).trim()
        );
        Ok(())
    }
}

fn render_nodes() -> Vec<PathBuf> {
    let mut nodes: Vec<_> = std::fs::read_dir("/dev/dri")
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_name().as_encoded_bytes().starts_with(b"renderD"))
        .map(|entry| entry.path())
        .collect();
    nodes.sort_unstable();
    nodes
}

fn pick_encoder(
    preset: &str,
    devices: &[PathBuf],
    mut probe: impl FnMut(&Selection) -> Result<()>,
) -> Result<Selection> {
    let mut failures = Vec::new();
    for &encoder in candidates(preset)? {
        let devices: Vec<_> = if encoder.uses_render_node() && !devices.is_empty() {
            devices.iter().cloned().map(Some).collect()
        } else {
            vec![None]
        };
        for device in devices {
            let selection = Selection { encoder, device };
            if encoder == Encoder::Gif {
                return Ok(selection);
            }
            match probe(&selection) {
                Ok(()) => return Ok(selection),
                Err(e) => failures.push(match &selection.device {
                    Some(device) => format!("{}: {e}", device.display()),
                    None => e.to_string(),
                }),
            }
        }
    }
    bail!("no usable encoder for {preset}: {}", failures.join("; "))
}

fn ffmpeg() -> Command {
    let mut command = Command::new("ffmpeg");
    command.args(["-y", "-loglevel", "error"]);
    command
}

pub(crate) struct VideoEncoder {
    process: Child,
    input: Option<BufWriter<ChildStdin>>,
    gif_frames: Option<TempFile>,
}

impl VideoEncoder {
    pub(crate) fn open(
        preset: &str,
        size: (u32, u32),
        fps: u32,
        output: &Path,
        audio: Option<(&Path, &str)>,
    ) -> Result<Self> {
        let selected = pick_encoder(preset, &render_nodes(), |encoder| encoder.probe(size, fps))?;
        let mut cmd = selected.command();
        cmd.args(["-f", "rawvideo", "-pix_fmt", "rgba", "-video_size"])
            .arg(format!("{}x{}", size.0, size.1))
            .arg("-framerate")
            .arg(fps.to_string())
            .args(["-i", "pipe:0"]);
        if let Some((path, _)) = audio {
            cmd.arg("-i").arg(path);
        }
        selected.video_options(&mut cmd);
        if let Some((_, filter)) = audio {
            cmd.args([
                "-map", "1:a:0", "-af", filter, "-c:a", "aac", "-b:a", "192k",
            ]);
        }
        let gif_frames = (selected.encoder == Encoder::Gif)
            .then(|| TempFile::unique("reaper-gif-frames", "nut"))
            .transpose()?;
        let destination = gif_frames
            .as_ref()
            .map_or(output, |frames| frames.path.as_path());
        eprintln!(
            "reaper-render: encoding with {}{}",
            selected.encoder.codec(),
            selected
                .device
                .as_ref()
                .map_or_else(String::new, |path| format!(" on {}", path.display()))
        );
        let process = cmd
            .arg(destination)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()
            .context("starting FFmpeg encoder")?;
        let mut enc = Self {
            process,
            input: None,
            gif_frames,
        };
        enc.input = Some(BufWriter::with_capacity(
            128 * 1024,
            enc.process.stdin.take().context("missing encoder stdin")?,
        ));
        Ok(enc)
    }

    pub(crate) fn input(&mut self) -> Result<&mut BufWriter<ChildStdin>> {
        self.input.as_mut().context("missing encoder input")
    }

    pub(crate) fn finish(mut self, output: &Path) -> Result<()> {
        let mut input = self.input.take().context("missing encoder input")?;
        let flushed = input.flush();
        drop(input);
        let status = self.process.wait()?;
        ensure!(status.success(), "FFmpeg video encoder failed ({status})");
        flushed.context("writing final video frame")?;
        if let Some(frames) = &self.gif_frames {
            encode_gif(&frames.path, output)?;
        }
        Ok(())
    }
}

impl Drop for VideoEncoder {
    fn drop(&mut self) {
        if !matches!(self.process.try_wait(), Ok(Some(_))) {
            let _ = self.process.kill();
            self.input.take();
            let _ = self.process.wait();
        }
    }
}

fn encode_gif(frames: &Path, output: &Path) -> Result<()> {
    let palette = TempFile::unique("reaper-gif-palette", "png")?;
    let status = ffmpeg()
        .arg("-i")
        .arg(frames)
        .args([
            "-vf",
            "palettegen=stats_mode=diff",
            "-frames:v",
            "1",
            "-update",
            "1",
        ])
        .arg(&palette.path)
        .stdin(Stdio::null())
        .status()
        .context("starting GIF palette generation")?;
    ensure!(
        status.success(),
        "FFmpeg GIF palette generation failed ({status})"
    );
    let status = ffmpeg()
        .arg("-i")
        .arg(frames)
        .arg("-i")
        .arg(&palette.path)
        .args([
            "-lavfi",
            "paletteuse=dither=sierra2_4a:diff_mode=rectangle",
            "-f",
            "gif",
        ])
        .arg(output)
        .stdin(Stdio::null())
        .status()
        .context("starting GIF encoding")?;
    ensure!(status.success(), "FFmpeg GIF encoding failed ({status})");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn share_probes_in_order_through_nvidia_vaapi_qsv_and_x264() -> Result<()> {
        let choices = ["h264_nvenc", "h264_vaapi", "h264_qsv", "libx264"];
        let devices = [PathBuf::from("/dev/dri/renderD128")];
        for (idx, expected) in choices.iter().enumerate() {
            let mut probed = Vec::new();
            let selected = pick_encoder("share", &devices, |candidate| {
                let codec = candidate.encoder.codec();
                probed.push(codec);
                ensure!(codec == *expected, "unavailable");
                Ok(())
            })?;
            assert_eq!(probed, choices[..=idx]);
            assert_eq!(selected.encoder.codec(), *expected);
            assert_eq!(
                selected.device.as_ref(),
                selected.encoder.uses_render_node().then_some(&devices[0])
            );
        }
        Ok(())
    }

    #[test]
    fn sharp_and_showcase_fall_back_to_h264_and_gif_bypasses_codec_probe() -> Result<()> {
        let mut probed = Vec::new();
        for preset in ["sharp", "showcase"] {
            let selected = pick_encoder(preset, &[], |candidate| {
                probed.push(candidate.encoder.codec());
                ensure!(candidate.encoder == Encoder::X264, "unavailable");
                Ok(())
            })?;
            assert_eq!(selected.encoder, Encoder::X264);
        }
        assert_eq!(
            probed,
            [
                "hevc_nvenc",
                "hevc_vaapi",
                "hevc_qsv",
                "libx265",
                "libx264",
                "av1_nvenc",
                "av1_vaapi",
                "libsvtav1",
                "h264_nvenc",
                "h264_vaapi",
                "h264_qsv",
                "libx264",
            ]
        );
        assert_eq!(
            pick_encoder("gif", &[], |_| bail!("unexpected probe"))?.encoder,
            Encoder::Gif
        );
        Ok(())
    }
}
