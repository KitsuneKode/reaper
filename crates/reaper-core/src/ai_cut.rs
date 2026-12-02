use crate::project::{BackdropConfig, ChapterMarker, FrameStyle, VideoProject, WebcamConfig};
use crate::telemetry::ZoomKeyframe;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CutSuggestion {
    pub start_ms: u64,
    pub end_ms: u64,
    pub reason: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptWord {
    pub word: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyzeOptions {
    #[serde(default = "default_noise_db")]
    pub noise_db: f64,
    #[serde(default = "default_min_silence_s")]
    pub min_silence_s: f64,
    #[serde(default = "default_margin_ms")]
    pub keep_margin_ms: u64,
    #[serde(default)]
    pub apply: bool,
    #[serde(default)]
    pub transcript: Vec<TranscriptWord>,
}

fn default_noise_db() -> f64 {
    -34.0
}
fn default_min_silence_s() -> f64 {
    0.65
}
fn default_margin_ms() -> u64 {
    180
}

impl Default for AnalyzeOptions {
    fn default() -> Self {
        Self {
            noise_db: default_noise_db(),
            min_silence_s: default_min_silence_s(),
            keep_margin_ms: default_margin_ms(),
            apply: false,
            transcript: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalysisReport {
    pub cuts: Vec<CutSuggestion>,
    pub chapters: Vec<ChapterMarker>,
    pub total_saved_ms: u64,
    pub applied: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AgentVideoPatch {
    pub title: Option<String>,
    pub transition: Option<String>,
    pub speed: Option<f64>,
    pub trim_start_ms: Option<u64>,
    pub trim_end_ms: Option<u64>,
    pub cuts: Option<Vec<[u64; 2]>>,
    pub keep_pause_near_ms: Option<u64>,
    pub clear_cuts: Option<bool>,
    pub zooms: Option<Vec<ZoomKeyframe>>,
    pub chapters: Option<Vec<ChapterMarker>>,
    pub backdrop: Option<BackdropConfig>,
    pub frame: Option<FrameStyle>,
    pub webcam: Option<WebcamConfig>,
    pub smooth_cursor: Option<bool>,
    pub click_ripples: Option<bool>,
    pub show_keystrokes: Option<bool>,
}

const FILLER_WORDS: &[&str] = &["um", "uh", "uhh", "umm", "erm", "hmm", "ah", "ahh"];

pub fn parse_silencedetect_stderr(
    stderr: &str,
    duration_ms: u64,
    keep_margin_ms: u64,
) -> Vec<CutSuggestion> {
    let mut raw_spans: Vec<(u64, u64)> = Vec::new();
    let mut open_start: Option<u64> = None;

    for line in stderr.lines() {
        if let Some(pos) = line.find("silence_start:") {
            let val_s = line[pos + "silence_start:".len()..]
                .split_whitespace()
                .next()
                .unwrap_or("");
            if let Ok(sec) = val_s.parse::<f64>() {
                open_start = Some((sec.max(0.0) * 1000.0).round() as u64);
            }
        } else if let Some(pos) = line.find("silence_end:") {
            let val_s = line[pos + "silence_end:".len()..]
                .split('|')
                .next()
                .unwrap_or("")
                .trim();
            if let Ok(sec) = val_s.parse::<f64>() {
                let end_ms = (sec.max(0.0) * 1000.0).round() as u64;
                let start_ms = open_start.take().unwrap_or(0);
                if end_ms > start_ms {
                    raw_spans.push((start_ms, end_ms));
                }
            }
        }
    }
    if let Some(s) = open_start {
        if duration_ms > s {
            raw_spans.push((s, duration_ms));
        }
    }

    let mut out = Vec::new();
    for (s, e) in raw_spans {
        let is_edge_start = s <= 150;
        let is_edge_end = duration_ms > 0 && e + 150 >= duration_ms;
        let cut_s = if is_edge_start {
            s
        } else {
            s.saturating_add(keep_margin_ms)
        };
        let cut_e = if is_edge_end {
            e
        } else {
            e.saturating_sub(keep_margin_ms)
        };
        if cut_e > cut_s + 220 {
            let secs = (cut_e - cut_s) as f64 / 1000.0;
            let reason = if is_edge_start {
                "dead_intro"
            } else if is_edge_end {
                "dead_outro"
            } else {
                "silence"
            };
            out.push(CutSuggestion {
                start_ms: cut_s,
                end_ms: cut_e,
                reason: reason.into(),
                label: format!("Silence ({secs:.1}s)"),
            });
        }
    }
    out
}

pub fn detect_filler_cuts(words: &[TranscriptWord]) -> Vec<CutSuggestion> {
    let mut cuts = Vec::new();
    for w in words {
        let norm = w
            .word
            .trim()
            .trim_matches(|c: char| !c.is_ascii_alphanumeric())
            .to_ascii_lowercase();
        if FILLER_WORDS.contains(&norm.as_str()) && w.end_ms > w.start_ms + 80 {
            cuts.push(CutSuggestion {
                start_ms: w.start_ms.saturating_sub(30),
                end_ms: w.end_ms.saturating_add(30),
                reason: "filler".into(),
                label: format!("Filler \"{}\"", norm),
            });
        }
    }
    cuts
}

pub fn merge_cut_ranges(mut cuts: Vec<CutSuggestion>) -> Vec<CutSuggestion> {
    cuts.sort_by_key(|c| c.start_ms);
    let mut merged: Vec<CutSuggestion> = Vec::new();
    for c in cuts {
        if let Some(last) = merged.last_mut() {
            if c.start_ms <= last.end_ms + 120 {
                last.end_ms = last.end_ms.max(c.end_ms);
                if last.reason != c.reason {
                    last.reason = "cleanup".into();
                    last.label = "Silence & filler".into();
                }
                continue;
            }
        }
        merged.push(c);
    }
    merged
}

pub fn suggest_chapters(project: &VideoProject) -> Vec<ChapterMarker> {
    if !project.chapters.is_empty() {
        return project.chapters.clone();
    }
    let mut chapters = vec![ChapterMarker {
        t_ms: 0,
        title: "Intro".into(),
    }];
    for (idx, z) in project.zooms.iter().enumerate() {
        chapters.push(ChapterMarker {
            t_ms: z.start_ms,
            title: format!("Highlight {}", idx + 1),
        });
    }
    chapters.sort_by_key(|c| c.t_ms);
    chapters.dedup_by(|a, b| a.t_ms.abs_diff(b.t_ms) < 500);
    chapters
}

pub fn analyze_video_project(
    project: &VideoProject,
    opts: &AnalyzeOptions,
) -> Result<AnalysisReport, String> {
    let mut cuts = Vec::new();
    if project.video_path.is_empty() || !Path::new(&project.video_path).exists() {
        return Err("source video file does not exist for silence analysis".into());
    }
    let noise = opts.noise_db.clamp(-60.0, -10.0);
    let min_d = opts.min_silence_s.clamp(0.2, 5.0);
    let filter = format!("silencedetect=noise={noise:.1}dB:d={min_d:.2}");
    let out = Command::new("ffmpeg")
        .args([
            "-hide_banner",
            "-i",
            &project.video_path,
            "-af",
            &filter,
            "-f",
            "null",
            "-",
        ])
        .output()
        .map_err(|e| format!("ffmpeg silencedetect failed: {e}"))?;
    let stderr = String::from_utf8_lossy(&out.stderr);
    if !out.status.success() {
        if stderr.contains("does not contain any stream")
            || stderr.contains("Output file does not contain any stream")
        {
            return Err("recording has no audio track to analyze".into());
        }
        let tail = stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("decode error");
        return Err(format!("silence analysis failed: {tail}"));
    }
    cuts.extend(parse_silencedetect_stderr(
        &stderr,
        project.duration_ms,
        opts.keep_margin_ms,
    ));
    if !opts.transcript.is_empty() {
        cuts.extend(detect_filler_cuts(&opts.transcript));
    }
    let merged = merge_cut_ranges(cuts);
    let total_saved_ms = merged
        .iter()
        .map(|c| c.end_ms.saturating_sub(c.start_ms))
        .sum();
    let chapters = suggest_chapters(project);
    Ok(AnalysisReport {
        cuts: merged,
        chapters,
        total_saved_ms,
        applied: opts.apply,
    })
}

pub fn apply_agent_patch(project: &mut VideoProject, patch: AgentVideoPatch) {
    if let Some(t) = patch.title {
        if !t.trim().is_empty() {
            project.title = t;
        }
    }
    if let Some(tr) = patch.transition {
        if matches!(tr.as_str(), "cut" | "fade" | "dissolve" | "zoom-punch") {
            project.transition = tr;
        }
    }
    if let Some(sp) = patch.speed {
        project.trim.speed = sp.clamp(0.5, 4.0);
    }
    if let Some(s) = patch.trim_start_ms {
        project.trim.start_ms = s.min(project.duration_ms);
    }
    if let Some(e) = patch.trim_end_ms {
        project.trim.end_ms = e.clamp(project.trim.start_ms + 250, project.duration_ms.max(250));
    }
    if patch.clear_cuts == Some(true) {
        project.trim.cuts.clear();
    }
    if let Some(cuts) = patch.cuts {
        project.trim.cuts = cuts.into_iter().filter(|[a, b]| b > a).collect();
    }
    if let Some(keep_ms) = patch.keep_pause_near_ms {
        project
            .trim
            .cuts
            .retain(|[a, b]| !(keep_ms + 450 >= *a && keep_ms <= *b + 450));
    }
    if let Some(zooms) = patch.zooms {
        project.zooms = zooms;
    }
    if let Some(chapters) = patch.chapters {
        project.chapters = chapters;
    }
    if let Some(bg) = patch.backdrop {
        project.backdrop = bg;
    }
    if let Some(fr) = patch.frame {
        project.frame = fr;
    }
    if let Some(wc) = patch.webcam {
        project.webcam = wc;
    }
    if let Some(sc) = patch.smooth_cursor {
        project.smooth_cursor = sc;
    }
    if let Some(cr) = patch.click_ripples {
        project.click_ripples = cr;
    }
    if let Some(sk) = patch.show_keystrokes {
        project.show_keystrokes = sk;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{BackdropConfig, FrameStyle, VideoTrimRange, WebcamConfig};

    #[test]
    fn parses_silencedetect_with_natural_breath_margin_and_filler_words() {
        let log = "\
[silencedetect @ 0x1] silence_start: 0.000
[silencedetect @ 0x1] silence_end: 1.200 | silence_duration: 1.200
[silencedetect @ 0x1] silence_start: 4.500
[silencedetect @ 0x1] silence_end: 6.100 | silence_duration: 1.600
";
        let sil = parse_silencedetect_stderr(log, 10_000, 180);
        assert_eq!(sil.len(), 2);
        assert_eq!(sil[0].reason, "dead_intro");
        assert_eq!(sil[0].start_ms, 0);
        assert_eq!(sil[0].end_ms, 1020);
        assert_eq!(sil[1].reason, "silence");
        assert_eq!(sil[1].start_ms, 4680);
        assert_eq!(sil[1].end_ms, 5920);

        let fillers = detect_filler_cuts(&[
            TranscriptWord {
                word: "Just".into(),
                start_ms: 1200,
                end_ms: 1450,
            },
            TranscriptWord {
                word: "um,".into(),
                start_ms: 1500,
                end_ms: 1760,
            },
            TranscriptWord {
                word: "record".into(),
                start_ms: 1850,
                end_ms: 2200,
            },
        ]);
        assert_eq!(fillers.len(), 1);
        assert_eq!(fillers[0].reason, "filler");
    }

    #[test]
    fn agent_patch_can_keep_pause_and_set_transition() {
        let mut proj = VideoProject {
            id: "vid-ai".into(),
            revision: 1,
            title: "Take".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            video_path: "".into(),
            proxy_path: None,
            peaks_path: None,
            poster_path: None,
            webcam_path: None,
            telemetry_path: None,
            cursor_baked_in: false,
            audio_tracks: vec![],
            first_frame_mono_us: None,
            width: 1920,
            height: 1080,
            fps: 60,
            duration_ms: 20_000,
            backdrop: BackdropConfig::default(),
            frame: FrameStyle::default(),
            trim: VideoTrimRange {
                start_ms: 0,
                end_ms: 20_000,
                cuts: vec![[2000, 3200], [8000, 9400]],
                speed: 1.0,
            },
            zooms: vec![],
            chapters: vec![],
            transition: "cut".into(),
            smooth_cursor: true,
            click_ripples: true,
            show_keystrokes: false,
            cursor_scale: 1.0,
            webcam: WebcamConfig::default(),
            audio_mix: reaper_audio::AudioMixConfig::default(),
            preview_audio_path: None,
            monitor_tracks: vec![],
            monitor_switches: vec![],
            monitor_transition_ms: 320,
            telemetry: None,
        };
        apply_agent_patch(
            &mut proj,
            AgentVideoPatch {
                transition: Some("dissolve".into()),
                keep_pause_near_ms: Some(8500),
                ..Default::default()
            },
        );
        assert_eq!(proj.transition, "dissolve");
        assert_eq!(proj.trim.cuts, vec![[2000, 3200]]);
    }
}
