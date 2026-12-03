use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EasingStyle {
    Quick,
    #[default]
    Smooth,
    Mellow,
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
    #[serde(default)]
    pub monitor: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PauseAcknowledgement {
    pub connector: String,
    pub paused: bool,
    pub requested_realtime_us: u64,
    pub acknowledged_realtime_us: u64,
    /// The recorder's timestamp when its IPC version returns one.
    pub effective_realtime_us: Option<u64>,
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pause_acknowledgements: Vec<PauseAcknowledgement>,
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
            monitor: samples[i].monitor.clone(),
            shape: samples[i].shape.clone(),
        });
    }
    out
}

pub fn generate_auto_zooms(
    samples: &[CursorSample],
    duration_ms: u64,
    default_scale: f64,
) -> Vec<ZoomKeyframe> {
    let clicks: Vec<&CursorSample> = samples
        .iter()
        .filter(|s| {
            s.clicked
                && s.button.as_deref() != Some("dwell")
                && duration_ms.saturating_sub(s.t_ms) >= 1000
        })
        .collect();
    if clicks.is_empty() {
        return Vec::new();
    }
    let scale = default_scale.clamp(1.2, 4.0);
    let max_end = duration_ms.saturating_sub(800).max(1000);
    let merge_gap_ms = 2500u64;
    let pre_ms = 300u64;
    let post_ms = 2500u64;
    let min_range_ms = 1000u64;
    let max_bbox_w = 0.50 / scale;
    let max_bbox_h = 0.70 / scale;

    struct Cluster {
        start_ms: u64,
        end_ms: u64,
        min_x: f64,
        max_x: f64,
        min_y: f64,
        max_y: f64,
    }

    let mut clusters: Vec<Cluster> = Vec::new();
    for click in clicks {
        let start = click.t_ms.saturating_sub(pre_ms);
        let end = (click.t_ms + post_ms)
            .min(max_end)
            .max((start + min_range_ms).min(duration_ms));
        if end <= start {
            continue;
        }
        let cx = click.x.clamp(0.05, 0.95);
        let cy = click.y.clamp(0.05, 0.95);
        if let Some(last) = clusters.last_mut() {
            let next_min_x = last.min_x.min(cx);
            let next_max_x = last.max_x.max(cx);
            let next_min_y = last.min_y.min(cy);
            let next_max_y = last.max_y.max(cy);
            let fits_bbox =
                (next_max_x - next_min_x) <= max_bbox_w && (next_max_y - next_min_y) <= max_bbox_h;
            if start <= last.end_ms + merge_gap_ms && fits_bbox {
                last.end_ms = last.end_ms.max(end);
                last.min_x = next_min_x;
                last.max_x = next_max_x;
                last.min_y = next_min_y;
                last.max_y = next_max_y;
                continue;
            }
            // Prevent distant consecutive clusters from overlapping (which teleports camera focus).
            if start < last.end_ms {
                let split = start.max(last.start_ms.saturating_add(400));
                last.end_ms = split;
            }
        }
        let adjusted_start = clusters.last().map_or(start, |prev| start.max(prev.end_ms));
        if end <= adjusted_start.saturating_add(300) {
            continue;
        }
        clusters.push(Cluster {
            start_ms: adjusted_start,
            end_ms: end,
            min_x: cx,
            max_x: cx,
            min_y: cy,
            max_y: cy,
        });
    }

    clusters
        .into_iter()
        .enumerate()
        .map(|(idx, c)| ZoomKeyframe {
            id: format!("auto-zoom-{}", idx + 1),
            start_ms: c.start_ms,
            end_ms: c.end_ms,
            target_x: ((c.min_x + c.max_x) * 0.5).clamp(0.08, 0.92),
            target_y: ((c.min_y + c.max_y) * 0.5).clamp(0.08, 0.92),
            scale,
            easing: EasingStyle::Smooth,
            auto: true,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spring_smoothing_damps_cursor_jitter() {
        let raw = vec![
            CursorSample {
                t_ms: 0,
                x: 0.2,
                y: 0.2,
                clicked: false,
                button: None,
                monitor: None,
                shape: None,
            },
            CursorSample {
                t_ms: 16,
                x: 0.8,
                y: 0.8,
                clicked: false,
                button: None,
                monitor: None,
                shape: None,
            },
            CursorSample {
                t_ms: 32,
                x: 0.2,
                y: 0.2,
                clicked: false,
                button: None,
                monitor: None,
                shape: None,
            },
        ];
        let smoothed = smooth_cursor_samples(&raw, 14.0);
        assert_eq!(smoothed.len(), 3);
        assert!(smoothed[1].x < 0.6);
        assert!(smoothed[1].x > 0.2);
    }

    #[test]
    fn dwell_only_telemetry_does_not_generate_a_zoom() {
        let dwell = CursorSample {
            t_ms: 1000,
            x: 0.3,
            y: 0.4,
            clicked: true,
            button: Some("dwell".into()),
            monitor: None,
            shape: None,
        };
        assert!(generate_auto_zooms(&[dwell], 10_000, 2.0).is_empty());
    }

    #[test]
    fn auto_zoom_clusters_nearby_clicks_and_splits_distant_ones() {
        let samples = vec![
            CursorSample {
                t_ms: 1000,
                x: 0.30,
                y: 0.40,
                clicked: true,
                button: Some("left".into()),
                monitor: None,
                shape: None,
            },
            CursorSample {
                t_ms: 1500,
                x: 0.90,
                y: 0.90,
                clicked: true,
                button: Some("dwell".into()),
                monitor: None,
                shape: None,
            },
            CursorSample {
                t_ms: 1900,
                x: 0.34,
                y: 0.42,
                clicked: true,
                button: Some("left".into()),
                monitor: None,
                shape: None,
            },
            CursorSample {
                t_ms: 6500,
                x: 0.80,
                y: 0.70,
                clicked: true,
                button: Some("left".into()),
                monitor: None,
                shape: None,
            },
            CursorSample {
                t_ms: 9500,
                x: 0.50,
                y: 0.50,
                clicked: true,
                button: Some("left".into()),
                monitor: None,
                shape: None,
            },
        ];
        let zooms = generate_auto_zooms(&samples, 10_000, 2.0);
        assert_eq!(zooms.len(), 2);
        assert_eq!(zooms[0].start_ms, 700);
        assert_eq!(zooms[0].end_ms, 4400);
        assert!((zooms[0].target_x - 0.32).abs() < 1e-6);
        assert_eq!(zooms[1].start_ms, 6200);
        assert_eq!(zooms[1].end_ms, 9000);
    }
}
