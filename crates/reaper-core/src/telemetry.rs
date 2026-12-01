use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EasingStyle {
    Quick,
    Smooth,
    Mellow,
}

impl Default for EasingStyle {
    fn default() -> Self {
        Self::Smooth
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CursorSample {
    pub t_ms: u64,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub clicked: bool,
    #[serde(default)]
    pub button: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct KeystrokeEvent {
    pub t_ms: u64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ZoomKeyframe {
    pub id: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub target_x: f64,
    pub target_y: f64,
    pub scale: f64,
    pub easing: EasingStyle,
    #[serde(default)]
    pub auto: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TelemetrySidecar {
    pub version: u32,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub duration_ms: u64,
    pub samples: Vec<CursorSample>,
    pub keystrokes: Vec<KeystrokeEvent>,
}

pub fn smooth_cursor_samples(samples: &[CursorSample], stiffness: f64) -> Vec<CursorSample> {
    if samples.len() <= 2 {
        return samples.to_vec();
    }
    let omega = stiffness.clamp(4.0, 40.0);
    let mut out = Vec::with_capacity(samples.len());
    let mut x = samples[0].x;
    let mut y = samples[0].y;
    let mut vx = 0.0;
    let mut vy = 0.0;
    out.push(samples[0].clone());

    for i in 1..samples.len() {
        let dt = ((samples[i].t_ms.saturating_sub(samples[i - 1].t_ms)) as f64 / 1000.0)
            .clamp(0.001, 0.1);
        let ax = omega * omega * (samples[i].x - x) - 2.0 * omega * vx;
        let ay = omega * omega * (samples[i].y - y) - 2.0 * omega * vy;
        vx += ax * dt;
        vy += ay * dt;
        x = (x + vx * dt).clamp(0.0, 1.0);
        y = (y + vy * dt).clamp(0.0, 1.0);
        out.push(CursorSample {
            t_ms: samples[i].t_ms,
            x,
            y,
            clicked: samples[i].clicked,
            button: samples[i].button.clone(),
        });
    }
    out
}

pub fn generate_auto_zooms(
    samples: &[CursorSample],
    duration_ms: u64,
    default_scale: f64,
) -> Vec<ZoomKeyframe> {
    let clicks: Vec<&CursorSample> = samples.iter().filter(|s| s.clicked).collect();
    if clicks.is_empty() {
        return Vec::new();
    }
    let scale = default_scale.clamp(1.2, 2.5);
    let mut blocks: Vec<ZoomKeyframe> = Vec::new();
    let merge_gap_ms = 2400u64;
    let pre_ms = 260u64;
    let post_ms = 1400u64;

    for (idx, click) in clicks.iter().enumerate() {
        let start = click.t_ms.saturating_sub(pre_ms);
        let end = (click.t_ms + post_ms).min(duration_ms.max(click.t_ms + 600));
        if let Some(last) = blocks.last_mut() {
            let dist = ((last.target_x - click.x).powi(2) + (last.target_y - click.y).powi(2)).sqrt();
            if start <= last.end_ms + merge_gap_ms && dist < 0.25 {
                last.end_ms = last.end_ms.max(end);
                last.target_x = (last.target_x + click.x) * 0.5;
                last.target_y = (last.target_y + click.y) * 0.5;
                continue;
            }
        }
        blocks.push(ZoomKeyframe {
            id: format!("auto-zoom-{}", idx + 1),
            start_ms: start,
            end_ms: end,
            target_x: click.x.clamp(0.08, 0.92),
            target_y: click.y.clamp(0.08, 0.92),
            scale,
            easing: EasingStyle::Smooth,
            auto: true,
        });
    }
    blocks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spring_smoothing_damps_cursor_jitter() {
        let raw = vec![
            CursorSample { t_ms: 0, x: 0.2, y: 0.2, clicked: false, button: None },
            CursorSample { t_ms: 16, x: 0.8, y: 0.8, clicked: false, button: None },
            CursorSample { t_ms: 32, x: 0.2, y: 0.2, clicked: false, button: None },
        ];
        let smoothed = smooth_cursor_samples(&raw, 14.0);
        assert_eq!(smoothed.len(), 3);
        assert!(smoothed[1].x < 0.6);
        assert!(smoothed[1].x > 0.2);
    }

    #[test]
    fn auto_zoom_clusters_nearby_clicks_and_splits_distant_ones() {
        let samples = vec![
            CursorSample { t_ms: 1000, x: 0.30, y: 0.40, clicked: true, button: Some("left".into()) },
            CursorSample { t_ms: 1900, x: 0.34, y: 0.42, clicked: true, button: Some("left".into()) },
            CursorSample { t_ms: 6500, x: 0.80, y: 0.70, clicked: true, button: Some("left".into()) },
        ];
        let zooms = generate_auto_zooms(&samples, 10_000, 1.75);
        assert_eq!(zooms.len(), 2);
        assert_eq!(zooms[0].start_ms, 740);
        assert_eq!(zooms[0].end_ms, 3300);
        assert_eq!(zooms[1].start_ms, 6240);
    }
}
