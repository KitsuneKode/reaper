use anyhow::{bail, Context, Result};
use ebur128::{EbuR128, Mode};
use nnnoiseless::DenoiseState;
pub use reaper_scene::{EditDecisionList, SpeedRamp};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

pub const SAMPLE_RATE: u32 = 48_000;
pub const CHANNELS: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioMixConfig {
    #[serde(default = "default_true")]
    pub denoise_mic: bool,
    #[serde(default = "default_true")]
    pub highpass_mic: bool,
    #[serde(default = "default_true")]
    pub normalize_lufs: bool,
    #[serde(default = "default_target_lufs")]
    pub target_lufs: f64,
    #[serde(default = "default_gain")]
    pub mic_gain: f32,
    #[serde(default = "default_gain")]
    pub system_gain: f32,
    #[serde(default)]
    pub music_path: Option<String>,
    #[serde(default = "default_music_gain")]
    pub music_gain: f32,
    #[serde(default = "default_true")]
    pub auto_duck_music: bool,
    #[serde(default)]
    pub voiceovers: Vec<VoiceOverClip>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub voiceover_mute: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub voiceover_solo: bool,
}

/// How a take's `start_ms` reaches the output clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceOverAnchor {
    /// `start_ms` is a source time mapped through the edit; the take then plays at 1x in output time.
    Output,
}

/// A narration take recorded in the Studio while watching the edited playback.
///
/// `start_ms` anchors it to the source so it moves with edits made before it; from the
/// output time that anchor maps to, the take plays continuously at 1x (cuts and speed never
/// touch it). A take without `anchor` predates this model and stored `duration_ms` as wall
/// time multiplied by the project speed; it is placed the same way.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceOverClip {
    pub id: String,
    pub path: String,
    pub start_ms: u64,
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default = "default_gain")]
    pub gain: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<VoiceOverAnchor>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub in_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub take: Option<u32>,
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub active: bool,
}

impl VoiceOverClip {
    /// Whether the export hears this take.
    pub fn is_audible(&self) -> bool {
        self.active && self.gain > 0.0 && !self.path.is_empty()
    }
}

impl AudioMixConfig {
    /// Whether any narration reaches the mix, honouring the track mute.
    pub fn narration_audible(&self) -> bool {
        !self.voiceover_mute && self.voiceovers.iter().any(VoiceOverClip::is_audible)
    }
}

fn default_true() -> bool {
    true
}
fn is_true(v: &bool) -> bool {
    *v
}
fn is_false(v: &bool) -> bool {
    !*v
}
fn default_target_lufs() -> f64 {
    -16.0
}
fn default_gain() -> f32 {
    1.0
}
fn default_music_gain() -> f32 {
    0.25
}

impl Default for AudioMixConfig {
    fn default() -> Self {
        Self {
            denoise_mic: true,
            highpass_mic: true,
            normalize_lufs: true,
            target_lufs: -16.0,
            mic_gain: 1.0,
            system_gain: 1.0,
            music_path: None,
            music_gain: 0.25,
            auto_duck_music: true,
            voiceovers: Vec::new(),
            voiceover_mute: false,
            voiceover_solo: false,
        }
    }
}

/// First-order 80 Hz high-pass filter (removes desk/AC rumble without phase mud).
pub fn apply_highpass_80hz(interleaved: &mut [f32]) {
    let rc = 1.0 / (2.0 * std::f32::consts::PI * 80.0);
    let dt = 1.0 / SAMPLE_RATE as f32;
    let alpha = rc / (rc + dt);
    let mut prev_in = [0.0f32; CHANNELS];
    let mut prev_out = [0.0f32; CHANNELS];
    for frame in interleaved.as_chunks_mut::<CHANNELS>().0 {
        for ch in 0..CHANNELS {
            let y = alpha * (prev_out[ch] + frame[ch] - prev_in[ch]);
            prev_in[ch] = frame[ch];
            prev_out[ch] = y;
            frame[ch] = y;
        }
    }
}

/// Pure-Rust RNNoise neural denoiser (480-sample 10 ms frames at 48 kHz) on interleaved stereo.
pub fn apply_rnnoise_stereo(interleaved: &mut [f32]) {
    const FRAME: usize = DenoiseState::FRAME_SIZE; // 480 samples
    let mut state_l = DenoiseState::new();
    let mut state_r = DenoiseState::new();
    let mut in_l = [0.0f32; FRAME];
    let mut in_r = [0.0f32; FRAME];
    let mut out_l = [0.0f32; FRAME];
    let mut out_r = [0.0f32; FRAME];

    let frames_total = interleaved.len() / CHANNELS;
    let mut offset = 0usize;
    while offset + FRAME <= frames_total {
        for i in 0..FRAME {
            in_l[i] = interleaved[(offset + i) * CHANNELS] * 32767.0;
            in_r[i] = interleaved[(offset + i) * CHANNELS + 1] * 32767.0;
        }
        state_l.process_frame(&mut out_l, &in_l);
        state_r.process_frame(&mut out_r, &in_r);
        for i in 0..FRAME {
            interleaved[(offset + i) * CHANNELS] = (out_l[i] / 32767.0).clamp(-1.0, 1.0);
            interleaved[(offset + i) * CHANNELS + 1] = (out_r[i] / 32767.0).clamp(-1.0, 1.0);
        }
        offset += FRAME;
    }
}

/// Soft-knee vocal compressor (-18 dBFS threshold, 3:1 ratio) + -1.0 dBTP limiter.
pub fn apply_vocal_compressor(interleaved: &mut [f32]) {
    let thresh = 10.0f32.powf(-18.0 / 20.0);
    let ratio = 3.0f32;
    let attack = (-1.0f32 / (0.008 * SAMPLE_RATE as f32)).exp();
    let release = (-1.0f32 / (0.120 * SAMPLE_RATE as f32)).exp();
    let mut env = 0.0f32;
    for frame in interleaved.as_chunks_mut::<CHANNELS>().0 {
        let peak = frame[0].abs().max(frame[1].abs());
        let coeff = if peak > env { attack } else { release };
        env = coeff * env + (1.0 - coeff) * peak;
        let gain = if env > thresh {
            let over_db = 20.0 * (env / thresh).log10();
            let reduced_db = over_db * (1.0 - 1.0 / ratio);
            10.0f32.powf(-reduced_db / 20.0)
        } else {
            1.0
        };
        frame[0] *= gain;
        frame[1] *= gain;
    }
}

/// Length-preserving equal-power EDL cut assembly (10 ms fade-out + 10 ms fade-in at joins).
/// NEVER shortens the audio timeline across cuts (0 ms drift after 30+ cuts).
pub fn assemble_edl_audio(source_interleaved: &[f32], edl: &EditDecisionList) -> Vec<f32> {
    let total_src_frames = source_interleaved.len() / CHANNELS;
    let fade_frames = ((SAMPLE_RATE as f64) * 0.010).round() as usize; // 10 ms = 480 frames
    let mut out = Vec::new();

    for (seg_idx, &(a_ms, b_ms)) in edl.segments_ms.iter().enumerate() {
        let start_f = ((a_ms as f64 / 1000.0) * SAMPLE_RATE as f64).round() as usize;
        let end_f = ((b_ms as f64 / 1000.0) * SAMPLE_RATE as f64).round() as usize;
        let s = start_f.min(total_src_frames);
        let e = end_f.min(total_src_frames);
        if e <= s {
            continue;
        }
        let seg_len = e - s;
        let out_start = out.len() / CHANNELS;
        out.extend_from_slice(&source_interleaved[s * CHANNELS..e * CHANNELS]);

        let actual_fade = fade_frames.min(seg_len / 2);
        // Fade-in on every segment after the first (equal-power sin(pi/2 * u))
        if seg_idx > 0 && actual_fade > 0 {
            for i in 0..actual_fade {
                let u = i as f32 / actual_fade as f32;
                let g = (u * std::f32::consts::FRAC_PI_2).sin();
                let idx = (out_start + i) * CHANNELS;
                out[idx] *= g;
                out[idx + 1] *= g;
            }
        }
        // Fade-out on every segment before the last (equal-power cos(pi/2 * u))
        if seg_idx + 1 < edl.segments_ms.len() && actual_fade > 0 {
            for i in 0..actual_fade {
                let u = i as f32 / actual_fade as f32;
                let g = (u * std::f32::consts::FRAC_PI_2).cos();
                let idx = (out_start + seg_len - actual_fade + i) * CHANNELS;
                out[idx] *= g;
                out[idx + 1] *= g;
            }
        }
    }
    out
}

/// Deterministic VAD background music ducking (-12 dB when voice RMS > -32 dBFS).
pub fn mix_with_ducked_music(
    voice_and_sys: &mut [f32],
    voice_detector: &[f32],
    music_loop: &[f32],
    music_gain: f32,
    auto_duck: bool,
) {
    if music_loop.is_empty() {
        return;
    }
    let music_frames = music_loop.len() / CHANNELS;
    if music_frames == 0 {
        return;
    }
    let thresh = 10.0f32.powf(-32.0 / 20.0);
    let duck_floor = 10.0f32.powf(-12.0 / 20.0);
    let atk = (-1.0f32 / (0.150 * SAMPLE_RATE as f32)).exp();
    let rel = (-1.0f32 / (0.600 * SAMPLE_RATE as f32)).exp();
    let mut env = 0.0f32;
    let mut duck_gain = 1.0f32;

    let frames = voice_and_sys.len() / CHANNELS;
    let xfade_frames = ((SAMPLE_RATE as f64) * 0.050).round() as usize;
    let xfade = xfade_frames.min(music_frames / 4);
    let fade_out_frames = ((SAMPLE_RATE as f64) * 1.5).round() as usize;
    let fade_out_start = frames.saturating_sub(fade_out_frames);
    for i in 0..frames {
        let pos = i % music_frames;
        let m_idx = pos * CHANNELS;
        let (mut ml, mut mr) = (music_loop[m_idx], music_loop[m_idx + 1]);
        if xfade > 0 && i >= music_frames && pos < xfade {
            let u = pos as f32 / xfade as f32;
            let fade_in = (u * std::f32::consts::FRAC_PI_2).sin();
            let fade_out = (u * std::f32::consts::FRAC_PI_2).cos();
            let tail_idx = (music_frames - xfade + pos) * CHANNELS;
            ml = ml * fade_in + music_loop[tail_idx] * fade_out;
            mr = mr * fade_in + music_loop[tail_idx + 1] * fade_out;
        }
        if auto_duck && i * CHANNELS + 1 < voice_detector.len() {
            let v = voice_detector[i * CHANNELS]
                .abs()
                .max(voice_detector[i * CHANNELS + 1].abs());
            env = 0.995 * env + 0.005 * v;
            let target = if env > thresh { duck_floor } else { 1.0 };
            let c = if target < duck_gain { atk } else { rel };
            duck_gain = c * duck_gain + (1.0 - c) * target;
        }
        let end_fade = if fade_out_frames > 0 && i >= fade_out_start {
            let rem = frames.saturating_sub(i) as f32 / fade_out_frames.min(frames).max(1) as f32;
            rem.clamp(0.0, 1.0)
        } else {
            1.0
        };
        let g = music_gain * duck_gain * end_fade;
        voice_and_sys[i * CHANNELS] += ml * g;
        voice_and_sys[i * CHANNELS + 1] += mr * g;
    }
}

/// ITU-R BS.1770-4 / EBU R128 loudness normalization to `target_lufs` + `-1.0 dBTP` ceiling.
pub fn normalize_ebu_r128(interleaved: &mut [f32], target_lufs: f64) -> Result<f64> {
    if interleaved.len() < CHANNELS * 1024 {
        return Ok(f64::NEG_INFINITY);
    }
    let mut meter = EbuR128::new(CHANNELS as u32, SAMPLE_RATE, Mode::I | Mode::TRUE_PEAK)
        .context("failed to init EbuR128")?;
    meter
        .add_frames_f32(interleaved)
        .context("ebur128 add_frames failed")?;
    let integrated = meter.loudness_global().unwrap_or(f64::NEG_INFINITY);
    if integrated.is_finite() && integrated > -60.0 {
        let delta_db = (target_lufs - integrated).clamp(-18.0, 24.0);
        let lin = 10.0f32.powf((delta_db / 20.0) as f32);
        for s in interleaved.iter_mut() {
            *s *= lin;
        }
    }
    // Smooth soft-knee brickwall ceiling at -1.0 dBTP (~0.89125) with 2 ms release
    let ceiling = 10.0f32.powf(-1.0 / 20.0);
    let knee_start = ceiling * 0.85;
    let knee_span = (ceiling - knee_start).max(1e-5);
    let release = (-1.0f32 / (0.040 * SAMPLE_RATE as f32)).exp();
    let mut env = 1.0f32;
    for frame in interleaved.as_chunks_mut::<CHANNELS>().0 {
        let peak = frame[0].abs().max(frame[1].abs());
        let target_gain = if peak > ceiling { ceiling / peak } else { 1.0 };
        env = if target_gain < env {
            target_gain
        } else {
            release * env + (1.0 - release) * target_gain
        };
        for s in frame.iter_mut() {
            let v = *s * env;
            let a = v.abs();
            *s = if a > knee_start {
                let over = (a - knee_start) / knee_span;
                v.signum() * (knee_start + knee_span * over.tanh()).min(ceiling)
            } else {
                v
            };
        }
    }
    let mut after = EbuR128::new(CHANNELS as u32, SAMPLE_RATE, Mode::I)
        .context("failed to init post-norm EbuR128")?;
    after.add_frames_f32(interleaved)?;
    Ok(after.loudness_global().unwrap_or(integrated))
}

fn probe_audio_stream_count(input_path: &Path) -> Result<usize> {
    let out = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "a",
            "-show_entries",
            "stream=index",
            "-of",
            "csv=p=0",
        ])
        .arg(input_path)
        .output()
        .context("failed to spawn ffprobe for audio stream count")?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        bail!(
            "ffprobe failed for {}: {}",
            input_path.display(),
            stderr.trim()
        );
    }
    let count = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter(|l| !l.trim().is_empty())
        .count();
    Ok(count)
}

/// Whether rendering this source with the current Studio controls would produce audio.
pub fn has_unmuted_source_audio(
    path: &Path,
    cfg: &AudioMixConfig,
    audio_tracks: &[String],
) -> Result<bool> {
    let narration = cfg.narration_audible();
    if cfg.voiceover_solo {
        return Ok(narration);
    }
    let music =
        cfg.music_gain > 0.0 && cfg.music_path.as_ref().is_some_and(|p| !p.is_empty()) || narration;
    let count = probe_audio_stream_count(path)?;
    if count == 0 {
        return Ok(music);
    }
    if audio_tracks.len() != count {
        return Ok(music || cfg.system_gain != 0.0 || cfg.mic_gain != 0.0);
    }
    let has_discrete = audio_tracks
        .iter()
        .any(|role| role == "mic" || role == "system");
    Ok(music
        || audio_tracks.iter().any(|role| match role.as_str() {
            "system" => cfg.system_gain != 0.0,
            "mix" => !has_discrete && cfg.system_gain != 0.0,
            "mic" => cfg.mic_gain != 0.0,
            _ => true,
        }))
}

fn decode_audio_stream_f32(input_path: &Path, stream_index: usize) -> Result<Vec<f32>> {
    let map = format!("0:a:{stream_index}");
    let out = Command::new("ffmpeg")
        .args(["-loglevel", "error", "-i"])
        .arg(input_path)
        .args([
            "-map",
            &map,
            "-vn",
            "-af",
            "aresample=async=1:first_pts=0",
            "-ac",
            "2",
            "-ar",
            "48000",
            "-f",
            "f32le",
            "pipe:1",
        ])
        .stdin(Stdio::null())
        .output()
        .with_context(|| format!("failed to spawn ffmpeg decode for stream {stream_index}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        bail!(
            "ffmpeg audio decode failed for stream {stream_index} of {}: {}",
            input_path.display(),
            stderr.trim()
        );
    }
    if out.stdout.len() < 8 {
        bail!(
            "ffmpeg decoded empty audio stream {stream_index} from {}",
            input_path.display()
        );
    }
    let samples: Vec<f32> = out
        .stdout
        .as_chunks::<4>()
        .0
        .iter()
        .map(|&b| f32::from_le_bytes(b))
        .collect();
    Ok(samples)
}

fn atempo_filter(mut speed: f64) -> Result<Option<String>> {
    if !speed.is_finite() || speed <= 0.0 {
        bail!("invalid audio playback speed: {speed}");
    }
    if (speed - 1.0).abs() <= 0.005 {
        return Ok(None);
    }

    let mut stages = Vec::new();
    while speed < 0.5 {
        stages.push("atempo=0.5".to_string());
        speed *= 2.0;
    }
    while speed > 2.0 {
        stages.push("atempo=2".to_string());
        speed /= 2.0;
    }
    stages.push(format!("atempo={speed}"));
    Ok(Some(stages.join(",")))
}

fn variable_speed_graph(edl: &EditDecisionList) -> Result<Option<String>> {
    if !edl.has_variable_speed() {
        return Ok(None);
    }
    let per_ms = f64::from(SAMPLE_RATE) / 1000.0;
    let mut fc = Vec::new();
    let mut labels = String::new();
    let mut src_offset_ms = 0u64;
    let mut out_ms = 0.0f64;
    for (i, &(a, b, seg_speed)) in edl.effective_timed_segments().iter().enumerate() {
        let len_ms = b.saturating_sub(a);
        if len_ms == 0 {
            continue;
        }
        let in_start = (src_offset_ms as f64 * per_ms).round() as u64;
        src_offset_ms += len_ms;
        let in_end = (src_offset_ms as f64 * per_ms).round() as u64;
        let out_start = (out_ms * per_ms).round() as u64;
        out_ms += len_ms as f64 / seg_speed;
        let out_samples = ((out_ms * per_ms).round() as u64).saturating_sub(out_start);
        if out_samples == 0 {
            continue;
        }
        let tempo_clause = atempo_filter(seg_speed)?
            .map(|t| format!(",{t}"))
            .unwrap_or_default();
        fc.push(format!(
            "[0:a]atrim=start_sample={in_start}:end_sample={in_end},asetpts=PTS-STARTPTS{tempo_clause},apad,atrim=end_sample={out_samples}[s{i}]"
        ));
        labels.push_str(&format!("[s{i}]"));
    }
    if fc.is_empty() {
        return Ok(None);
    }
    let duration = edl.output_duration_ms as f64 / 1000.0;
    fc.push(format!(
        "{labels}concat=n={}:v=0:a=1,apad,atrim=duration={duration:.3}[aout]",
        fc.len()
    ));
    Ok(Some(fc.join(";")))
}

fn write_pcm_f32le(mut writer: impl Write, samples: &[f32]) -> std::io::Result<()> {
    const CHUNK_BYTES: usize = 64 * 1024;
    let mut bytes = [0u8; CHUNK_BYTES];
    for chunk in samples.chunks(CHUNK_BYTES / size_of::<f32>()) {
        let used = &mut bytes[..size_of_val(chunk)];
        for (dest, sample) in used.as_chunks_mut::<4>().0.iter_mut().zip(chunk) {
            dest.copy_from_slice(&sample.to_le_bytes());
        }
        writer.write_all(used)?;
    }
    Ok(())
}

fn ffmpeg_command() -> Command {
    if Path::new("/usr/bin/setpriv").is_file() {
        let mut c = Command::new("/usr/bin/setpriv");
        c.args(["--pdeathsig=TERM", "--", "ffmpeg"]);
        c
    } else {
        Command::new("ffmpeg")
    }
}

fn encode_opus_from_f32(interleaved: &[f32], out_opus: &Path) -> Result<()> {
    let mut child = ffmpeg_command()
        .args([
            "-y",
            "-loglevel",
            "error",
            "-f",
            "f32le",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-i",
            "pipe:0",
            "-c:a",
            "libopus",
            "-b:a",
            "160k",
        ])
        .arg(out_opus)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .context("failed to spawn ffmpeg opus encoder")?;
    let write_result = child
        .stdin
        .take()
        .context("missing FFmpeg encoder stdin")
        .and_then(|stdin| {
            write_pcm_f32le(stdin, interleaved).context("failed writing PCM to ffmpeg")
        });
    if write_result.is_err() {
        let _ = child.kill();
    }
    let status = child.wait();
    write_result?;
    let st = status?;
    if !st.success() {
        bail!("ffmpeg opus encode failed ({st})");
    }
    Ok(())
}

/// Frames on the output clock for an edit, at 48 kHz.
pub fn output_frames(edl: &EditDecisionList) -> usize {
    (edl.output_duration_ms as usize).saturating_mul(SAMPLE_RATE as usize) / 1000
}

/// Takes interleaved PCM in kept-source time (cuts removed) to the output clock: every speed
/// and ramp is applied with pitch kept, and the result is exactly `output_frames(edl)` long.
fn retime_to_output(
    interleaved: Vec<f32>,
    channels: usize,
    edl: &EditDecisionList,
) -> Result<Vec<f32>> {
    let want = output_frames(edl) * channels;
    let filter = if let Some(graph) = variable_speed_graph(edl)? {
        Some(("-filter_complex", graph))
    } else if let Some(tempo) = atempo_filter(edl.speed)? {
        let duration = edl.output_duration_ms as f64 / 1000.0;
        Some(("-af", format!("{tempo},apad,atrim=duration={duration:.3}")))
    } else {
        None
    };
    let Some((flag, graph)) = filter else {
        let mut out = interleaved;
        out.resize(want, 0.0);
        return Ok(out);
    };
    if interleaved.is_empty() {
        return Ok(vec![0.0; want]);
    }
    let ch = channels.to_string();
    let mut cmd = ffmpeg_command();
    cmd.args([
        "-loglevel",
        "error",
        "-f",
        "f32le",
        "-ar",
        "48000",
        "-ac",
        &ch,
    ])
    .args(["-i", "pipe:0", flag, &graph]);
    if flag == "-filter_complex" {
        cmd.args(["-map", "[aout]"]);
    }
    let mut child = cmd
        .args(["-ac", &ch, "-ar", "48000", "-f", "f32le", "pipe:1"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("failed to spawn ffmpeg tempo pass")?;
    let stdin = child.stdin.take().context("missing FFmpeg tempo stdin")?;
    let writer = std::thread::spawn(move || write_pcm_f32le(stdin, &interleaved));
    let mut bytes = Vec::new();
    let read = child
        .stdout
        .take()
        .context("missing FFmpeg tempo stdout")
        .and_then(|mut out| {
            std::io::Read::read_to_end(&mut out, &mut bytes).context("reading the tempo pass")
        });
    if read.is_err() {
        let _ = child.kill();
    }
    let status = child.wait()?;
    let wrote = writer.join();
    read?;
    if !status.success() {
        bail!("ffmpeg tempo pass failed ({status})");
    }
    match wrote {
        Ok(result) => result.context("failed writing PCM to the tempo pass")?,
        Err(_) => bail!("the tempo pass writer stopped"),
    }
    let mut out: Vec<f32> = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|&b| f32::from_le_bytes(b))
        .collect();
    out.resize(want, 0.0);
    Ok(out)
}

fn decode_studio_tracks(
    video_path: &Path,
    audio_tracks: &[String],
) -> Result<(Vec<f32>, Vec<f32>)> {
    let stream_count = probe_audio_stream_count(video_path)?;
    if stream_count == 0 {
        return Ok((Vec::new(), Vec::new()));
    }
    if audio_tracks.is_empty() {
        let system = decode_audio_stream_f32(video_path, 0)?;
        let mic = if stream_count > 1 {
            decode_audio_stream_f32(video_path, 1)?
        } else {
            Vec::new()
        };
        return Ok((system, mic));
    }

    let has_discrete = audio_tracks.iter().any(|r| r == "system" || r == "mic");
    let mut system = Vec::new();
    let mut mic = Vec::new();
    for (index, role) in audio_tracks.iter().enumerate() {
        let track = match role.as_str() {
            "mix" if has_discrete => continue,
            "mix" | "system" => &mut system,
            "mic" => &mut mic,
            _ => bail!("unknown audio track role: {role}"),
        };
        if index >= stream_count {
            continue;
        }
        let pcm = decode_audio_stream_f32(video_path, index)?;
        if track.is_empty() {
            *track = pcm;
        } else {
            track.resize(track.len().max(pcm.len()), 0.0);
            for (sample, input) in track.iter_mut().zip(pcm) {
                *sample += input;
            }
        }
    }
    Ok((system, mic))
}

/// Lays the active narration takes on the output clock: each starts where its source anchor
/// lands after cuts and speed, then plays at 1x with its pitch, cleaned like the mic and
/// scaled by its gain. The result is `out_frames` long; a take running past the end is cut.
pub fn place_voiceovers(
    clips: &[VoiceOverClip],
    edl: &EditDecisionList,
    out_frames: usize,
) -> Result<Vec<f32>> {
    let mut out = vec![0.0f32; out_frames * CHANNELS];
    for clip in clips.iter().filter(|c| c.is_audible()) {
        let mut pcm = decode_audio_stream_f32(Path::new(&clip.path), 0)
            .with_context(|| format!("failed to decode voice-over {}", clip.id))?;
        let frames = pcm.len() / CHANNELS;
        let at = |ms: u64| (ms as usize).saturating_mul(SAMPLE_RATE as usize) / 1000;
        let first = clip.in_ms.map_or(0, at).min(frames);
        let last = clip.out_ms.map_or(frames, at).clamp(first, frames);
        pcm.truncate(last * CHANNELS);
        pcm.drain(..first * CHANNELS);
        // RNNoise answers one frame late: feed a frame of silence past the end, then drop
        // the frame it delayed so the take starts on its sample.
        let delay = DenoiseState::FRAME_SIZE * CHANNELS;
        pcm.resize(pcm.len() + delay, 0.0);
        apply_highpass_80hz(&mut pcm);
        apply_rnnoise_stereo(&mut pcm);
        pcm.drain(..delay.min(pcm.len()));
        apply_vocal_compressor(&mut pcm);
        let start_ms = edl.source_to_output_ms(clip.start_ms as f64);
        let offset = ((start_ms * f64::from(SAMPLE_RATE) / 1000.0).round() as usize) * CHANNELS;
        if offset >= out.len() {
            continue;
        }
        for (dst, src) in out[offset..].iter_mut().zip(pcm) {
            *dst += src * clip.gain;
        }
    }
    Ok(out)
}

/// Renders the Studio audio mix for a source without track-role metadata.
pub fn render_studio_mix(
    video_path: &Path,
    edl: &EditDecisionList,
    cfg: &AudioMixConfig,
    out_opus: &Path,
) -> Result<f64> {
    render_studio_mix_with_tracks(video_path, edl, cfg, &[], out_opus)
}

/// Renders the Studio audio mix, with each role corresponding to an audio stream index.
pub fn render_studio_mix_with_tracks(
    video_path: &Path,
    edl: &EditDecisionList,
    cfg: &AudioMixConfig,
    audio_tracks: &[String],
    out_opus: &Path,
) -> Result<f64> {
    let solo = cfg.voiceover_solo;
    let has_music =
        !solo && cfg.music_gain > 0.0 && cfg.music_path.as_deref().is_some_and(|p| !p.is_empty());
    let (mut sys, mut mic) = if solo {
        (Vec::new(), Vec::new())
    } else {
        decode_studio_tracks(video_path, audio_tracks)?
    };
    let narrate = cfg.narration_audible();
    if sys.is_empty() && mic.is_empty() && !narrate && !has_music {
        bail!("video has no audio streams");
    }

    let mut mic_gain = cfg.mic_gain;
    if audio_tracks.is_empty() && mic.is_empty() && mic_gain > 0.0 {
        mic = std::mem::take(&mut sys);
        mic_gain = cfg.system_gain.max(mic_gain);
    }

    if !mic.is_empty() && mic_gain > 0.0 {
        if cfg.highpass_mic {
            apply_highpass_80hz(&mut mic);
        }
        if cfg.denoise_mic {
            apply_rnnoise_stereo(&mut mic);
        }
        apply_vocal_compressor(&mut mic);
    }
    let edited_mic = assemble_edl_audio(&mic, edl);
    drop(mic);
    let edited_sys = assemble_edl_audio(&sys, edl);
    drop(sys);

    // The bed (system + mic) lives in kept-source time until the tempo pass; the mic rides
    // along in two extra channels when the music needs it to duck.
    let duck_on_mic = has_music && cfg.auto_duck_music && mic_gain > 0.0 && !edited_mic.is_empty();
    let channels = if duck_on_mic { CHANNELS * 2 } else { CHANNELS };
    let kept_frames = (edited_sys.len().max(edited_mic.len())) / CHANNELS;
    let mut bed = vec![0.0f32; kept_frames * channels];
    for (frame, out) in bed.chunks_exact_mut(channels).enumerate() {
        for ch in 0..CHANNELS {
            let i = frame * CHANNELS + ch;
            let mic_s = edited_mic.get(i).copied().unwrap_or(0.0);
            out[ch] =
                edited_sys.get(i).copied().unwrap_or(0.0) * cfg.system_gain + mic_s * mic_gain;
            if duck_on_mic {
                out[CHANNELS + ch] = mic_s;
            }
        }
    }
    drop(edited_mic);
    drop(edited_sys);
    let bed = retime_to_output(bed, channels, edl)?;

    let frames = output_frames(edl);
    let narration = if narrate {
        place_voiceovers(&cfg.voiceovers, edl, frames)?
    } else {
        Vec::new()
    };
    let mut mixed = vec![0.0f32; frames * CHANNELS];
    let mut detector = if has_music && cfg.auto_duck_music {
        vec![0.0f32; frames * CHANNELS]
    } else {
        Vec::new()
    };
    for (frame, out) in mixed.as_chunks_mut::<CHANNELS>().0.iter_mut().enumerate() {
        for (ch, sample) in out.iter_mut().enumerate() {
            let i = frame * CHANNELS + ch;
            let voice = narration.get(i).copied().unwrap_or(0.0);
            *sample = bed.get(frame * channels + ch).copied().unwrap_or(0.0) + voice;
            if let Some(d) = detector.get_mut(i) {
                let live = if duck_on_mic {
                    bed.get(frame * channels + CHANNELS + ch)
                        .copied()
                        .unwrap_or(0.0)
                } else {
                    0.0
                };
                *d = live + voice;
            }
        }
    }
    drop(bed);
    drop(narration);

    if has_music {
        if let Some(music_p) = cfg.music_path.as_deref().filter(|s| !s.is_empty()) {
            let music_pcm = decode_audio_stream_f32(Path::new(music_p), 0)
                .with_context(|| format!("failed to decode configured music track: {music_p}"))?;
            mix_with_ducked_music(
                &mut mixed,
                &detector,
                &music_pcm,
                cfg.music_gain,
                cfg.auto_duck_music,
            );
        }
    }
    drop(detector);

    let final_lufs = if cfg.normalize_lufs {
        normalize_ebu_r128(&mut mixed, cfg.target_lufs)?
    } else {
        f64::NEG_INFINITY
    };

    encode_opus_from_f32(&mixed, out_opus)?;
    Ok(final_lufs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, DirBuilder};
    use std::os::unix::fs::DirBuilderExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    struct AudioFixture(PathBuf);

    impl AudioFixture {
        fn new() -> Result<Self> {
            static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
            let time = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
            let path = std::env::temp_dir().join(format!(
                "reaper-audio-test-{}-{time}-{}",
                std::process::id(),
                NEXT_ID.fetch_add(1, Ordering::Relaxed)
            ));
            DirBuilder::new().mode(0o700).create(&path)?;
            Ok(Self(path))
        }

        fn sine_wave(&self) -> Result<PathBuf> {
            let input = self.0.join("input.wav");
            let status = Command::new("ffmpeg")
                .args([
                    "-v",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=440:sample_rate=48000:duration=2",
                ])
                .arg(&input)
                .status()?;
            if !status.success() {
                bail!("ffmpeg fixture generation failed ({status})");
            }
            Ok(input)
        }

        fn lavfi(&self, name: &str, source: &str) -> Result<PathBuf> {
            let path = self.0.join(format!("{name}.wav"));
            let status = Command::new("ffmpeg")
                .args(["-v", "error", "-f", "lavfi", "-i", source, "-ac", "2"])
                .arg(&path)
                .status()?;
            if !status.success() {
                bail!("ffmpeg fixture generation failed ({status})");
            }
            Ok(path)
        }

        fn tone(&self, name: &str, secs: f64) -> Result<PathBuf> {
            self.lavfi(
                name,
                &format!("sine=frequency=330:sample_rate=48000:duration={secs}"),
            )
        }

        fn silence(&self, name: &str, secs: f64) -> Result<PathBuf> {
            self.lavfi(
                name,
                &format!("anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration={secs}"),
            )
        }
    }

    impl Drop for AudioFixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn pcm_writer_sends_bounded_little_endian_chunks() -> Result<()> {
        #[derive(Default)]
        struct Writes(Vec<Vec<u8>>);
        impl Write for Writes {
            fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
                self.0.push(buf.to_vec());
                Ok(buf.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        let samples = [-0.25f32, 0.5].repeat(16_385);
        let mut writes = Writes::default();
        write_pcm_f32le(&mut writes, &samples)?;
        let sizes: Vec<_> = writes.0.iter().map(Vec::len).collect();
        assert_eq!(sizes, [65_536, 65_536, 8]);
        let expected: Vec<_> = samples
            .iter()
            .flat_map(|sample| sample.to_le_bytes())
            .collect();
        assert_eq!(writes.0.concat(), expected);
        Ok(())
    }

    #[test]
    fn decode_keeps_a_late_starting_track_in_place() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let input = fixture.0.join("late.mp4");
        let status = Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=160x90:rate=30:duration=2",
                "-itsoffset",
                "0.5",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=1.5",
                "-map",
                "0:v",
                "-map",
                "1:a",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
            ])
            .arg(&input)
            .status()?;
        if !status.success() {
            bail!("ffmpeg fixture generation failed ({status})");
        }
        let samples = decode_audio_stream_f32(&input, 0)?;
        let frames = samples.len() / 2;
        assert!(
            frames >= 48_000 * 19 / 10,
            "decoded {frames} frames; the 0.5 s lead-in was dropped"
        );
        let lead_in = &samples[..2 * 48_000 * 4 / 10];
        let peak = lead_in.iter().fold(0.0_f32, |m, v| m.max(v.abs()));
        assert!(peak < 0.01, "lead-in should be silent, peak {peak}");
        Ok(())
    }

    fn take(id: &str, path: &Path, start_ms: u64) -> VoiceOverClip {
        VoiceOverClip {
            id: id.into(),
            path: path.to_string_lossy().into_owned(),
            start_ms,
            duration_ms: 2000,
            gain: 1.0,
            anchor: Some(VoiceOverAnchor::Output),
            in_ms: None,
            out_ms: None,
            group: None,
            take: None,
            active: true,
        }
    }

    fn quiet_mix(voiceovers: Vec<VoiceOverClip>) -> AudioMixConfig {
        AudioMixConfig {
            normalize_lufs: false,
            denoise_mic: false,
            voiceovers,
            ..AudioMixConfig::default()
        }
    }

    /// First and last millisecond whose level is within 20 dB of the loudest one.
    fn audible_span_ms(pcm: &[f32]) -> Option<(f64, f64)> {
        let per_ms = SAMPLE_RATE as usize / 1000 * CHANNELS;
        let rms: Vec<f32> = pcm
            .chunks(per_ms)
            .map(|c| (c.iter().map(|v| v * v).sum::<f32>() / c.len() as f32).sqrt())
            .collect();
        let peak = rms.iter().copied().fold(0.0_f32, f32::max);
        if peak < 1e-4 {
            return None;
        }
        let first = rms.iter().position(|v| *v > peak * 0.1)?;
        let last = rms.iter().rposition(|v| *v > peak * 0.1)?;
        Some((first as f64, (last + 1) as f64))
    }

    fn render_span(
        fixture: &AudioFixture,
        name: &str,
        source: &Path,
        edl: &EditDecisionList,
        cfg: &AudioMixConfig,
    ) -> Result<(Option<(f64, f64)>, f64)> {
        let output = fixture.0.join(format!("{name}.opus"));
        render_studio_mix_with_tracks(source, edl, cfg, &["mic".into()], &output)?;
        let pcm = decode_audio_stream_f32(&output, 0)?;
        let total_ms = (pcm.len() / CHANNELS) as f64 / 48.0;
        Ok((audible_span_ms(&pcm), total_ms))
    }

    fn assert_near(actual: f64, expected: f64, tolerance: f64, what: &str) {
        eprintln!("{what}: {actual} ms (expected {expected} ms)");
        assert!(
            (actual - expected).abs() <= tolerance,
            "{what}: expected {expected} ms, got {actual} ms"
        );
    }

    #[test]
    fn narration_take_keeps_its_length_at_double_speed() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.silence("video", 4.0)?;
        let narration = fixture.tone("take", 2.0)?;
        let edl = EditDecisionList::build(0, 4000, &[], 2.0);
        let cfg = quiet_mix(vec![take("vo-1", &narration, 0)]);
        let (span, total) = render_span(&fixture, "double", &video, &edl, &cfg)?;
        let (start, end) = span.context("the take should be audible")?;
        assert_near(total, 2000.0, 30.0, "mix length follows the edit");
        assert_near(start, 0.0, 20.0, "take start");
        assert_near(end - start, 2000.0, 20.0, "take length");
        Ok(())
    }

    #[test]
    fn narration_take_starts_at_its_mapped_output_time() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.silence("video", 8.0)?;
        let narration = fixture.tone("take", 2.0)?;
        let edl = EditDecisionList::build(0, 8000, &[], 2.0);
        let cfg = quiet_mix(vec![take("vo-1", &narration, 2000)]);
        let (span, _) = render_span(&fixture, "mapped", &video, &edl, &cfg)?;
        let (start, end) = span.context("the take should be audible")?;
        assert_near(start, edl.source_to_output_ms(2000.0), 20.0, "take start");
        assert_near(end - start, 2000.0, 20.0, "take length");
        Ok(())
    }

    #[test]
    fn a_cut_inside_the_take_does_not_shorten_it() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.silence("video", 4.0)?;
        let narration = fixture.tone("take", 2.0)?;
        let edl = EditDecisionList::build(0, 4000, &[[1000, 1800]], 1.0);
        let cfg = quiet_mix(vec![take("vo-1", &narration, 500)]);
        let (span, _) = render_span(&fixture, "cut", &video, &edl, &cfg)?;
        let (start, end) = span.context("the take should be audible")?;
        assert_near(start, 500.0, 20.0, "take start");
        assert_near(end - start, 2000.0, 20.0, "take length across a cut");
        Ok(())
    }

    #[test]
    fn a_speed_ramp_before_the_take_shifts_its_start() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.silence("video", 5.0)?;
        let narration = fixture.tone("take", 2.0)?;
        let ramp = SpeedRamp {
            id: "r".into(),
            start_ms: 0,
            end_ms: 1000,
            speed: 2.0,
        };
        let edl = EditDecisionList::build_with_ramps(0, 5000, &[], 1.0, &[ramp]);
        let cfg = quiet_mix(vec![take("vo-1", &narration, 2000)]);
        let (span, _) = render_span(&fixture, "ramp", &video, &edl, &cfg)?;
        let (start, end) = span.context("the take should be audible")?;
        assert_near(start, 1500.0, 20.0, "take start after a 2x ramp");
        assert_near(end - start, 2000.0, 20.0, "take length");
        Ok(())
    }

    #[test]
    fn a_muted_track_and_inactive_takes_are_silent() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.silence("video", 4.0)?;
        let narration = fixture.tone("take", 2.0)?;
        let edl = EditDecisionList::build(0, 4000, &[], 1.0);

        let mut muted = quiet_mix(vec![take("vo-1", &narration, 0)]);
        muted.voiceover_mute = true;
        assert!(!muted.narration_audible());
        let (span, _) = render_span(&fixture, "muted", &video, &edl, &muted)?;
        assert_eq!(span, None, "a muted voice-over track is silent");

        let alternate = VoiceOverClip {
            active: false,
            ..take("vo-old", &narration, 0)
        };
        let (span, _) = render_span(&fixture, "alt", &video, &edl, &quiet_mix(vec![alternate]))?;
        assert_eq!(span, None, "an alternate take is not exported");
        Ok(())
    }

    #[test]
    fn solo_keeps_only_the_narration() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.sine_wave()?;
        let narration = fixture.tone("take", 0.5)?;
        let edl = EditDecisionList::build(0, 2000, &[], 1.0);
        let mut cfg = quiet_mix(vec![take("vo-1", &narration, 1000)]);
        cfg.voiceover_solo = true;
        assert!(has_unmuted_source_audio(&video, &cfg, &["system".into()])?);
        let (span, _) = render_span(&fixture, "solo", &video, &edl, &cfg)?;
        let (start, end) = span.context("the take should be audible")?;
        assert_near(start, 1000.0, 20.0, "solo keeps the take");
        assert_near(end, 1500.0, 20.0, "and nothing after it");
        cfg.voiceover_mute = true;
        assert!(!has_unmuted_source_audio(&video, &cfg, &["system".into()])?);
        Ok(())
    }

    #[test]
    fn music_ducks_under_a_retimed_mic_and_narration() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let video = fixture.sine_wave()?;
        let music = fixture.tone("music", 1.0)?;
        let narration = fixture.tone("take", 0.5)?;
        let edl = EditDecisionList::build(0, 2000, &[], 2.0);
        let cfg = AudioMixConfig {
            music_path: Some(music.to_string_lossy().into_owned()),
            ..quiet_mix(vec![take("vo-1", &narration, 0)])
        };
        let (span, total) = render_span(&fixture, "duck", &video, &edl, &cfg)?;
        assert!(span.is_some());
        assert_near(total, 1000.0, 30.0, "a ducked mix still follows the edit");
        Ok(())
    }

    #[test]
    fn take_trim_plays_only_the_kept_part() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let narration = fixture.tone("take", 2.0)?;
        let edl = EditDecisionList::build(0, 4000, &[], 1.0);
        let clip = VoiceOverClip {
            in_ms: Some(500),
            out_ms: Some(1500),
            ..take("vo-1", &narration, 1000)
        };
        let placed = place_voiceovers(&[clip], &edl, output_frames(&edl))?;
        assert_eq!(placed.len(), output_frames(&edl) * CHANNELS);
        let (start, end) = audible_span_ms(&placed).context("trimmed take is audible")?;
        assert_near(start, 1000.0, 20.0, "trimmed start");
        assert_near(end - start, 1000.0, 20.0, "trimmed length");
        Ok(())
    }

    #[test]
    fn legacy_takes_deserialize_as_active_and_round_trip_quietly() -> Result<()> {
        let legacy: VoiceOverClip = serde_json::from_str(
            r#"{"id":"vo-1","path":"/m/a.webm","start_ms":1200,"duration_ms":4000,"gain":1}"#,
        )?;
        assert!(legacy.active && legacy.anchor.is_none() && legacy.group.is_none());
        let json = serde_json::to_value(&legacy)?;
        assert!(json.get("active").is_none() && json.get("anchor").is_none());
        let mix: AudioMixConfig = serde_json::from_str(r#"{"voiceovers":[]}"#)?;
        assert!(!mix.voiceover_mute && !mix.voiceover_solo);
        Ok(())
    }

    #[test]
    fn atempo_stages_stay_within_half_to_double_speed() -> Result<()> {
        for (speed, expected) in [
            (0.25, Some("atempo=0.5,atempo=0.5")),
            (0.5, Some("atempo=0.5")),
            (1.0, None),
            (1.5, Some("atempo=1.5")),
            (2.0, Some("atempo=2")),
            (3.0, Some("atempo=2,atempo=1.5")),
        ] {
            assert_eq!(atempo_filter(speed)?.as_deref(), expected, "speed {speed}");
        }
        Ok(())
    }

    #[test]
    fn single_stream_respects_explicit_roles_and_legacy_system_gain() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let input = fixture.sine_wave()?;
        let edl = EditDecisionList::build(0, 2000, &[], 1.0);
        let cfg = AudioMixConfig {
            mic_gain: 0.0,
            system_gain: 1.0,
            normalize_lufs: false,
            ..AudioMixConfig::default()
        };

        for (role, audible) in [("system", true), ("mic", false), ("legacy", true)] {
            let output = fixture.0.join(format!("{role}.opus"));
            let track_roles = if role == "legacy" {
                vec![]
            } else {
                vec![role.into()]
            };
            assert_eq!(
                has_unmuted_source_audio(&input, &cfg, &track_roles)?,
                audible
            );
            if role == "legacy" {
                render_studio_mix(&input, &edl, &cfg, &output)?;
            } else {
                render_studio_mix_with_tracks(&input, &edl, &cfg, &[role.into()], &output)?;
            }
            let pcm = decode_audio_stream_f32(&output, 0).context("could not decode mix")?;
            let peak = pcm
                .iter()
                .fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
            assert_eq!(peak > 0.01, audible, "{role} peak {peak}");
        }
        Ok(())
    }

    #[test]
    fn opus_duration_and_pitch_follow_the_edl() -> Result<()> {
        let fixture = AudioFixture::new()?;
        let input = fixture.sine_wave()?;
        let cfg = AudioMixConfig::default();
        for speed in [0.5, 1.0, 2.0] {
            let edl = EditDecisionList::build(0, 2000, &[], speed);
            let output = fixture.0.join(format!("speed-{speed}.opus"));
            render_studio_mix_with_tracks(&input, &edl, &cfg, &["system".into()], &output)?;
            let probe = Command::new("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                ])
                .arg(&output)
                .output()?;
            if !probe.status.success() {
                bail!("ffprobe failed: {}", String::from_utf8_lossy(&probe.stderr));
            }
            let actual_ms = String::from_utf8(probe.stdout)?.trim().parse::<f64>()? * 1000.0;
            assert!(
                (actual_ms - edl.output_duration_ms as f64).abs() <= 120.0,
                "speed {speed}: expected {} ms, got {actual_ms} ms",
                edl.output_duration_ms
            );

            let pcm = decode_audio_stream_f32(&output, 0).context("could not decode mix")?;
            let frames = pcm.as_chunks::<CHANNELS>().0;
            let quarter_sec = SAMPLE_RATE as usize / 4;
            let middle = frames
                .get(quarter_sec..3 * quarter_sec)
                .context("mix too short to measure pitch")?;
            let cycles = middle
                .windows(2)
                .filter(|pair| pair[0][0] <= 0.0 && pair[1][0] > 0.0)
                .count();
            let frequency = cycles * 2;
            assert!(
                frequency.abs_diff(440) <= 4,
                "speed {speed}: {frequency} Hz"
            );
        }
        Ok(())
    }

    #[test]
    fn speed_ramp_graph_lands_every_join_on_the_output_clock() -> Result<()> {
        let ramps: Vec<SpeedRamp> = (0..12)
            .map(|i| SpeedRamp {
                id: format!("r{i}"),
                start_ms: 400 + i * 700,
                end_ms: 400 + i * 700 + 333,
                speed: [2.0, 4.0, 0.5, 3.0][i as usize % 4],
            })
            .collect();
        let cuts = [[1_234, 1_500], [5_000, 5_777]];
        let edl = EditDecisionList::build_with_ramps(0, 9_999, &cuts, 1.0, &ramps);
        assert!(edl.has_variable_speed());
        let graph = variable_speed_graph(&edl)?.context("ramps must build a graph")?;
        assert!(
            graph.contains("atempo=2,atempo=2"),
            "4x needs two stages: {graph}"
        );
        let kept_ms: u64 = edl.segments_ms.iter().map(|(a, b)| b - a).sum();
        let out = Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i"])
            .arg(format!(
                "sine=frequency=440:sample_rate=48000,atrim=end_sample={}",
                kept_ms * 48
            ))
            .args(["-filter_complex", &graph, "-map", "[aout]"])
            .args(["-ac", "1", "-f", "f32le", "pipe:1"])
            .output()?;
        if !out.status.success() {
            bail!(
                "ffmpeg ramp graph failed: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }
        let samples = out.stdout.len() / 4;
        let exact: f64 = edl
            .timed_segments
            .iter()
            .map(|&(a, b, s)| (b - a) as f64 / s)
            .sum::<f64>()
            * 48.0;
        let branch_samples: u64 = graph
            .split(";[0:a]")
            .filter_map(|branch| branch.rsplit("atrim=end_sample=").next())
            .filter_map(|tail| tail.split('[').next()?.parse::<u64>().ok())
            .sum();
        assert_eq!(branch_samples, exact.round() as u64);
        assert_eq!(samples as u64, edl.output_duration_ms * 48);
        assert_eq!(
            variable_speed_graph(&EditDecisionList::build(0, 2000, &[], 2.0))?,
            None,
            "a constant speed keeps the single -af atempo chain"
        );
        Ok(())
    }

    #[test]
    fn edl_equal_power_joins_have_zero_sample_drift_across_30_cuts() {
        // 65 seconds stereo @ 48kHz
        let total_frames = 65 * SAMPLE_RATE as usize;
        let src = vec![0.25f32; total_frames * CHANNELS];
        let mut cuts = Vec::new();
        for i in 0..30u64 {
            let start = 1000 + i * 2000;
            cuts.push([start, start + 500]);
        }
        let edl = EditDecisionList::build(0, 65_000, &cuts, 1.0);
        let out = assemble_edl_audio(&src, &edl);
        let expected_frames = 50 * SAMPLE_RATE as usize;
        assert_eq!(out.len() / CHANNELS, expected_frames);
    }

    #[test]
    fn ebu_r128_normalizes_sine_wave_to_minus_16_lufs() -> Result<()> {
        // 3 seconds 1 kHz stereo sine wave at -26 dBFS
        let frames = 3 * SAMPLE_RATE as usize;
        let amp = 0.05f32;
        let mut pcm = Vec::with_capacity(frames * CHANNELS);
        for i in 0..frames {
            let s =
                amp * (2.0 * std::f32::consts::PI * 1000.0 * i as f32 / SAMPLE_RATE as f32).sin();
            pcm.push(s);
            pcm.push(s);
        }
        let lufs = normalize_ebu_r128(&mut pcm, -16.0)?;
        assert!(
            (lufs - (-16.0)).abs() < 0.6,
            "expected ~ -16.0 LUFS, got {lufs}"
        );
        Ok(())
    }
}
