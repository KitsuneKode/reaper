//! Tiny synthesized interface sounds: short PCM WAVs built in memory, cached once in the
//! private runtime folder and handed to `pw-play` without waiting. Nothing ships as a file.

use crate::bridge_client::runtime_dir;
use std::f64::consts::TAU;
use std::fs::{self, File};
use std::io::{self, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const SAMPLE_RATE: u32 = 48_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sound {
    Shutter,
    Copy,
    Pin,
    RecordStart,
    RecordStop,
}

impl Sound {
    #[cfg(test)]
    pub const ALL: [Sound; 5] = [
        Sound::Shutter,
        Sound::Copy,
        Sound::Pin,
        Sound::RecordStart,
        Sound::RecordStop,
    ];

    fn name(self) -> &'static str {
        match self {
            Self::Shutter => "shutter",
            Self::Copy => "copy",
            Self::Pin => "pin",
            Self::RecordStart => "record-start",
            Self::RecordStop => "record-stop",
        }
    }

    /// Mono samples in `-1.0..=1.0`.
    pub fn samples(self) -> Vec<f64> {
        match self {
            Self::Shutter => shutter(),
            Self::Copy => blip(&[(1760.0, 2350.0)], 0.055, 0.30),
            Self::Pin => sequence(&[(880.0, 0.0), (1318.5, 0.065)], 0.09, 0.26),
            Self::RecordStart => sequence(&[(659.3, 0.0), (987.8, 0.085)], 0.12, 0.28),
            Self::RecordStop => sequence(&[(987.8, 0.0), (659.3, 0.085)], 0.12, 0.28),
        }
    }
}

fn len(secs: f64) -> usize {
    (secs * f64::from(SAMPLE_RATE)).round() as usize
}

/// Fast attack, exponential release: a percussive "tick" envelope.
fn envelope(t: f64, dur: f64) -> f64 {
    let attack = 0.004;
    if t < attack {
        t / attack
    } else {
        (-(t - attack) * 6.0 / dur.max(1e-3)).exp() * (1.0 - (t / dur).clamp(0.0, 1.0)).sqrt()
    }
}

/// A sine glide from `f0` to `f1` with a soft second harmonic.
fn blip(glides: &[(f64, f64)], dur: f64, gain: f64) -> Vec<f64> {
    let n = len(dur);
    let mut out = vec![0.0; n];
    for &(f0, f1) in glides {
        let mut phase = 0.0;
        for (i, s) in out.iter_mut().enumerate() {
            let t = i as f64 / f64::from(SAMPLE_RATE);
            let f = f0 + (f1 - f0) * (t / dur).min(1.0);
            phase += TAU * f / f64::from(SAMPLE_RATE);
            *s += gain * envelope(t, dur) * (phase.sin() + 0.18 * (2.0 * phase).sin());
        }
    }
    out
}

/// Notes `(freq, start)` each `note` seconds long, overlapping into one gentle chime.
fn sequence(notes: &[(f64, f64)], note: f64, gain: f64) -> Vec<f64> {
    let total = notes.iter().map(|(_, at)| at + note).fold(0.0, f64::max);
    let mut out = vec![0.0; len(total)];
    for &(f, at) in notes {
        let start = len(at);
        for (i, s) in blip(&[(f, f)], note, gain).into_iter().enumerate() {
            if let Some(o) = out.get_mut(start + i) {
                *o += s;
            }
        }
    }
    out
}

/// Two band-limited noise bursts — the mirror slap and the shutter curtain.
fn shutter() -> Vec<f64> {
    let mut out = vec![0.0; len(0.13)];
    let mut seed: u32 = 0x9e37_79b9;
    let mut noise = move || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        f64::from(seed) / f64::from(u32::MAX) * 2.0 - 1.0
    };
    for (at, dur, gain, cutoff) in [(0.0, 0.045, 0.55, 0.35), (0.058, 0.06, 0.42, 0.22)] {
        let start = len(at);
        let (mut lp, mut hp_prev, mut hp) = (0.0, 0.0, 0.0);
        for i in 0..len(dur) {
            let t = i as f64 / f64::from(SAMPLE_RATE);
            let x = noise();
            lp += cutoff * (x - lp);
            hp = 0.92 * (hp + lp - hp_prev);
            hp_prev = lp;
            if let Some(o) = out.get_mut(start + i) {
                *o += gain * envelope(t, dur) * hp;
            }
        }
    }
    out
}

/// A 16-bit PCM mono RIFF/WAVE file.
pub fn wav(samples: &[f64]) -> Vec<u8> {
    let data_len = u32::try_from(samples.len() * 2).unwrap_or(u32::MAX);
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    out.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for s in samples {
        let v = (s.clamp(-1.0, 1.0) * f64::from(i16::MAX)).round() as i16;
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

fn cached(dir: &Path, sound: Sound) -> io::Result<PathBuf> {
    let path = dir.join(format!("sfx-v1-{}.wav", sound.name()));
    if fs::symlink_metadata(&path).is_ok_and(|m| m.file_type().is_file() && m.len() > 44) {
        return Ok(path);
    }
    let tmp = dir.join(format!(".sfx-{}-{}.tmp", sound.name(), std::process::id()));
    let written = (|| {
        let mut file = File::options()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)?;
        file.write_all(&wav(&sound.samples()))?;
        fs::rename(&tmp, &path)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written.map(|()| path)
}

fn enabled() -> bool {
    std::env::var_os("REAPER_SFX").is_none_or(|v| v != "0")
        && crate::ui().is_none_or(|ui| ui.prefs.borrow().sfx_enabled)
}

/// Plays `sound` through PipeWire and returns at once. Silent when sounds are off,
/// `pw-play` is missing, or anything at all goes wrong.
pub fn play(sound: Sound) {
    if !enabled() {
        return;
    }
    let Ok(path) = cached(&runtime_dir(), sound) else {
        return;
    };
    let child = Command::new("pw-play")
        .args(["--volume", "0.55", "--media-role", "Notification"])
        .arg(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    if let Ok(mut child) = child {
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_sound_is_short_bounded_and_audible() {
        for sound in Sound::ALL {
            let s = sound.samples();
            let secs = s.len() as f64 / f64::from(SAMPLE_RATE);
            assert!((0.04..=0.25).contains(&secs), "{sound:?} lasts {secs:.3}s");
            let peak = s.iter().fold(0.0_f64, |m, v| m.max(v.abs()));
            assert!(peak > 0.08 && peak <= 1.0, "{sound:?} peak {peak:.3}");
            let tail = s[s.len() - s.len() / 20..]
                .iter()
                .fold(0.0_f64, |m, v| m.max(v.abs()));
            assert!(tail < peak * 0.2, "{sound:?} decays without a click");
        }
        assert_ne!(Sound::RecordStart.samples(), Sound::RecordStop.samples());
    }

    #[test]
    fn wav_header_is_valid_16_bit_mono_pcm() {
        let samples = Sound::Copy.samples();
        let bytes = wav(&samples);
        assert_eq!(&bytes[0..4], b"RIFF");
        assert_eq!(&bytes[8..16], b"WAVEfmt ");
        let u32_at =
            |i: usize| u32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
        let u16_at = |i: usize| u16::from_le_bytes([bytes[i], bytes[i + 1]]);
        assert_eq!(u32_at(4) as usize, bytes.len() - 8);
        assert_eq!(u16_at(20), 1, "PCM");
        assert_eq!(u16_at(22), 1, "mono");
        assert_eq!(u32_at(24), SAMPLE_RATE);
        assert_eq!(u16_at(34), 16);
        assert_eq!(&bytes[36..40], b"data");
        assert_eq!(u32_at(40) as usize, samples.len() * 2);
        assert_eq!(bytes.len(), 44 + samples.len() * 2);
        assert_eq!(wav(&[2.0, -2.0])[44..], [0xff, 0x7f, 0x01, 0x80], "clamped");
    }

    #[test]
    fn cache_writes_each_sound_once_privately() -> io::Result<()> {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("reaper-sfx-{}", std::process::id()));
        fs::create_dir_all(&dir)?;
        let a = cached(&dir, Sound::Shutter)?;
        let first = fs::metadata(&a)?.modified()?;
        let b = cached(&dir, Sound::Shutter)?;
        assert_eq!(a, b);
        assert_eq!(fs::metadata(&b)?.modified()?, first, "not rewritten");
        assert_eq!(fs::metadata(&a)?.permissions().mode() & 0o777, 0o600);
        assert_eq!(&fs::read(&a)?[0..4], b"RIFF");
        fs::remove_dir_all(&dir)
    }
}
