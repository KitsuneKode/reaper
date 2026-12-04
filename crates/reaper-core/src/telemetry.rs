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
    /// Cut straight to the zoom and back, with no ramp.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub instant: bool,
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SurfaceExposure {
    pub connector: String,
    pub surface: String,
    pub rect: crate::hypr::Rect,
    pub start_ms: u64,
    pub end_ms: u64,
}

pub struct SurfaceTracker {
    worker: Option<std::thread::JoinHandle<Vec<SurfaceExposure>>>,
}

impl SurfaceTracker {
    pub fn start(
        monitors: Vec<(String, crate::hypr::Rect)>,
        started: std::time::Instant,
        stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
        paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
        paused_total_ms: std::sync::Arc<std::sync::atomic::AtomicU64>,
    ) -> Self {
        use std::sync::atomic::Ordering::Relaxed;
        use std::time::{Duration, Instant};
        let worker = if monitors.is_empty() {
            None
        } else {
            Some(std::thread::spawn(move || {
                let interval = Duration::from_millis(33);
                let mut spans = Vec::<SurfaceExposure>::new();
                let mut active = std::collections::BTreeMap::<String, usize>::new();
                while !stop.load(Relaxed) {
                    let sample = Instant::now();
                    if paused.load(Relaxed) {
                        active.clear();
                    } else if let Some(rows) = visible_reaper_surfaces(&monitors) {
                        let at = (started.elapsed().as_millis() as u64)
                            .saturating_sub(paused_total_ms.load(Relaxed));
                        let mut next = std::collections::BTreeMap::new();
                        for (key, connector, surface, rect) in rows {
                            let i = active
                                .remove(&key)
                                .filter(|index| spans[*index].rect == rect)
                                .unwrap_or_else(|| {
                                    spans.push(SurfaceExposure {
                                        connector,
                                        surface,
                                        rect,
                                        start_ms: at,
                                        end_ms: at,
                                    });
                                    spans.len() - 1
                                });
                            spans[i].end_ms = at.saturating_add(interval.as_millis() as u64);
                            next.insert(key, i);
                        }
                        active = next;
                    }
                    std::thread::sleep(interval.saturating_sub(sample.elapsed()));
                }
                spans
            }))
        };
        Self { worker }
    }

    pub fn finish(&mut self, duration_ms: u64, offset_ms: i128) -> Vec<SurfaceExposure> {
        let mut spans = self
            .worker
            .take()
            .and_then(|worker| worker.join().ok())
            .unwrap_or_default();
        let to_source =
            |time| (i128::from(time) + offset_ms).clamp(0, i128::from(duration_ms)) as u64;
        for span in &mut spans {
            span.start_ms = to_source(span.start_ms);
            span.end_ms = to_source(span.end_ms);
        }
        spans.retain(|span| span.start_ms < span.end_ms);
        spans
    }

    #[cfg(test)]
    pub fn disabled() -> Self {
        Self { worker: None }
    }
}

type SurfaceRow = (String, String, String, crate::hypr::Rect);

fn visible_reaper_surfaces(monitors: &[(String, crate::hypr::Rect)]) -> Option<Vec<SurfaceRow>> {
    use crate::hypr::{hypr_ipc_command, HyprClient, Rect};
    let layers: serde_json::Value = serde_json::from_str(&hypr_ipc_command("j/layers")?).ok()?;
    let mut visible = Vec::new();
    for (connector, _) in monitors {
        let Some(levels) = layers[connector]["levels"].as_object() else {
            continue;
        };
        for layer in levels
            .values()
            .filter_map(serde_json::Value::as_array)
            .flatten()
        {
            let Some(surface) = layer["namespace"]
                .as_str()
                .filter(|name| name.starts_with("reaper-"))
            else {
                continue;
            };
            if layer["alpha"].as_f64().is_some_and(|alpha| alpha <= 0.01) {
                continue;
            }
            let Some(address) = layer["address"].as_str() else {
                continue;
            };
            let dimension = |name: &str| {
                layer[name]
                    .as_i64()
                    .and_then(|value| i32::try_from(value).ok())
            };
            let (Some(x), Some(y), Some(width), Some(height)) = (
                dimension("x"),
                dimension("y"),
                dimension("w"),
                dimension("h"),
            ) else {
                continue;
            };
            if width > 0 && height > 0 {
                visible.push((
                    format!("{connector}:{address}"),
                    connector.clone(),
                    surface.to_owned(),
                    Rect {
                        x,
                        y,
                        width,
                        height,
                    },
                ));
            }
        }
    }
    let clients: Vec<HyprClient> = hypr_ipc_command("j/clients")
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    for client in clients.into_iter().filter(|client| {
        client.mapped
            && !client.hidden
            && (client.class.starts_with("io.github.kitsunekode.Reaper")
                || client.class.starts_with("dev.kuwai.reaper"))
    }) {
        let rect = client.rect();
        for (connector, capture) in monitors {
            let overlap = rect.x < capture.x + capture.width
                && capture.x < rect.x + rect.width
                && rect.y < capture.y + capture.height
                && capture.y < rect.y + rect.height;
            if overlap {
                visible.push((
                    format!("{connector}:{}", client.address),
                    connector.clone(),
                    client.class.clone(),
                    rect,
                ));
            }
        }
    }
    Some(visible)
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub surface_exposure: Vec<SurfaceExposure>,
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
            instant: false,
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
