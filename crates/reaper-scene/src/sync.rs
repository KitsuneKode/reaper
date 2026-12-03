//! Where the camera is for any moment of the screen recording, and which output frames
//! show which part of the recordings. The preview (`src/lib/cameraSync.ts`), the GPU export
//! and the ffmpeg fallback all place the camera through [`camera_time_ms`] and
//! [`camera_runs`]; `tests/fixtures/camera-sync-golden.json` pins both ports.

use crate::EditDecisionList;
use serde::{Deserialize, Deserializer, Serialize};

/// The [`CameraSync`] layout this build writes.
pub const CAMERA_SYNC_VERSION: u32 = 1;

/// One uninterrupted stretch of camera footage.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct CameraSegment {
    /// Screen time (pauses removed) at which the segment's first frame was taken.
    pub screen_ms: f64,
    /// Where the segment starts in the camera file.
    pub camera_ms: f64,
    pub duration_ms: f64,
}

/// A pause in the recording: where it fell on the screen timeline and how long it lasted.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct CameraPause {
    pub screen_ms: f64,
    pub paused_ms: f64,
}

/// How the camera file lines up with the screen recording. Projects without it play the
/// camera on the screen clock, as before it existed.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CameraSync {
    pub version: u32,
    pub segments: Vec<CameraSegment>,
    #[serde(default)]
    pub pauses: Vec<CameraPause>,
}

impl CameraSync {
    /// How late the camera's first frame is after the screen's, in milliseconds.
    pub fn first_frame_offset_ms(&self) -> Option<f64> {
        self.segments.first().map(|s| s.screen_ms - s.camera_ms)
    }
}

/// Reads a stored [`CameraSync`]. A layout from a newer build, or a damaged one, falls back
/// to the screen clock instead of failing the whole project.
pub fn deserialize_camera_sync<'de, D>(deserializer: D) -> Result<Option<CameraSync>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(raw.and_then(migrate_camera_sync))
}

fn migrate_camera_sync(raw: serde_json::Value) -> Option<CameraSync> {
    let version = raw.get("version").and_then(serde_json::Value::as_u64)?;
    if version != u64::from(CAMERA_SYNC_VERSION) {
        return None;
    }
    let mut sync: CameraSync = serde_json::from_value(raw).ok()?;
    sync.segments.retain(|s| {
        s.screen_ms.is_finite()
            && s.camera_ms.is_finite()
            && s.duration_ms.is_finite()
            && s.duration_ms > 0.0
            && s.camera_ms >= 0.0
    });
    sync.segments
        .sort_by(|a, b| a.screen_ms.total_cmp(&b.screen_ms));
    (!sync.segments.is_empty()).then_some(sync)
}

/// The camera frame for one moment of the screen recording.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CameraTime {
    pub segment: usize,
    pub camera_ms: f64,
    /// False while the camera had no footage (before it started, or restarting after a
    /// pause): the nearest frame is held.
    pub live: bool,
}

/// Maps screen time to camera-file time. Gaps hold the first frame of the next segment;
/// after the last segment its final frame is held.
pub fn camera_time_ms(sync: Option<&CameraSync>, screen_ms: f64) -> CameraTime {
    let Some(segments) = sync
        .map(|s| s.segments.as_slice())
        .filter(|s| !s.is_empty())
    else {
        return CameraTime {
            segment: 0,
            camera_ms: screen_ms.max(0.0),
            live: true,
        };
    };
    for (i, seg) in segments.iter().enumerate() {
        if screen_ms < seg.screen_ms {
            return CameraTime {
                segment: i,
                camera_ms: seg.camera_ms,
                live: false,
            };
        }
        if screen_ms < seg.screen_ms + seg.duration_ms {
            return CameraTime {
                segment: i,
                camera_ms: seg.camera_ms + (screen_ms - seg.screen_ms),
                live: true,
            };
        }
    }
    let last = segments.len() - 1;
    let seg = segments[last];
    CameraTime {
        segment: last,
        camera_ms: seg.camera_ms + (seg.duration_ms - LAST_FRAME_LEAD_MS).max(0.0),
        live: false,
    }
}

const LAST_FRAME_LEAD_MS: f64 = 1.0;

/// A kept stretch of the recording and the output frames that show it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlannedSegment {
    pub start_ms: u64,
    pub end_ms: u64,
    pub speed: f64,
    pub out_start_ms: f64,
    pub first_frame: u64,
    pub end_frame: u64,
}

/// Which output frame shows which source moment, for every renderer.
#[derive(Debug, Clone, PartialEq)]
pub struct FramePlan {
    pub fps: u32,
    pub total_frames: u64,
    pub segments: Vec<PlannedSegment>,
}

impl FramePlan {
    pub fn new(edl: &EditDecisionList, fps: u32) -> Self {
        let fps = fps.max(1);
        let timed = edl.effective_timed_segments();
        let total_out_ms: f64 = timed
            .iter()
            .map(|&(a, b, s)| b.saturating_sub(a) as f64 / s)
            .sum();
        let total_frames = (total_out_ms * f64::from(fps) / 1000.0).ceil().max(1.0) as u64;
        let mut segments = Vec::with_capacity(timed.len());
        let mut cum_out_ms = 0.0;
        let mut next_frame = 0u64;
        for (start_ms, end_ms, speed) in timed {
            let out_start_ms = cum_out_ms;
            cum_out_ms += end_ms.saturating_sub(start_ms) as f64 / speed;
            let end_frame =
                ((cum_out_ms * f64::from(fps) / 1000.0).ceil() as u64).min(total_frames);
            if end_frame <= next_frame {
                continue;
            }
            segments.push(PlannedSegment {
                start_ms,
                end_ms,
                speed,
                out_start_ms,
                first_frame: next_frame,
                end_frame,
            });
            next_frame = end_frame;
        }
        Self {
            fps,
            total_frames,
            segments,
        }
    }

    /// The source moment output frame `frame` of `seg` shows.
    pub fn source_ms(&self, seg: &PlannedSegment, frame: u64) -> f64 {
        let local_out_ms =
            (frame as f64 * 1000.0 / f64::from(self.fps) - seg.out_start_ms).max(0.0);
        seg.start_ms as f64 + local_out_ms * seg.speed
    }
}

/// Consecutive output frames that read the camera the same way: `live` runs play from
/// `camera_ms` at `speed`, held runs repeat the frame at `camera_ms`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CameraRun {
    pub first_frame: u64,
    pub end_frame: u64,
    pub camera_ms: f64,
    pub speed: f64,
    pub live: bool,
}

impl CameraRun {
    pub fn frames(&self) -> u64 {
        self.end_frame - self.first_frame
    }
}

pub fn camera_runs(sync: Option<&CameraSync>, plan: &FramePlan) -> Vec<CameraRun> {
    let mut runs: Vec<CameraRun> = Vec::new();
    for seg in &plan.segments {
        let mut key: Option<(usize, bool)> = None;
        for frame in seg.first_frame..seg.end_frame {
            let at = camera_time_ms(sync, plan.source_ms(seg, frame));
            let this = (at.segment, at.live);
            if key == Some(this) {
                if let Some(run) = runs.last_mut() {
                    run.end_frame = frame + 1;
                }
                continue;
            }
            key = Some(this);
            runs.push(CameraRun {
                first_frame: frame,
                end_frame: frame + 1,
                camera_ms: at.camera_ms,
                speed: seg.speed,
                live: at.live,
            });
        }
    }
    runs
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sync() -> CameraSync {
        CameraSync {
            version: CAMERA_SYNC_VERSION,
            segments: vec![
                CameraSegment {
                    screen_ms: 400.0,
                    camera_ms: 0.0,
                    duration_ms: 1800.0,
                },
                CameraSegment {
                    screen_ms: 2550.0,
                    camera_ms: 1800.0,
                    duration_ms: 2000.0,
                },
            ],
            pauses: vec![CameraPause {
                screen_ms: 2200.0,
                paused_ms: 2000.0,
            }],
        }
    }

    #[test]
    fn legacy_projects_play_the_camera_on_the_screen_clock() {
        let at = camera_time_ms(None, 1234.0);
        assert_eq!(at.camera_ms, 1234.0);
        assert!(at.live);
        assert_eq!(camera_time_ms(None, -5.0).camera_ms, 0.0);
    }

    #[test]
    fn late_start_and_restart_hold_the_next_first_frame() {
        let s = sync();
        assert_eq!(s.first_frame_offset_ms(), Some(400.0));
        let before = camera_time_ms(Some(&s), 100.0);
        assert_eq!((before.camera_ms, before.live), (0.0, false));
        assert_eq!(camera_time_ms(Some(&s), 1400.0).camera_ms, 1000.0);
        let gap = camera_time_ms(Some(&s), 2300.0);
        assert_eq!((gap.segment, gap.camera_ms, gap.live), (1, 1800.0, false));
        assert_eq!(camera_time_ms(Some(&s), 3550.0).camera_ms, 2800.0);
        let after = camera_time_ms(Some(&s), 9000.0);
        assert_eq!((after.camera_ms, after.live), (3799.0, false));
    }

    #[test]
    fn unknown_or_damaged_layouts_fall_back_to_the_screen_clock() {
        let read = |raw: &str| -> Option<CameraSync> {
            #[derive(Deserialize)]
            struct Holder {
                #[serde(default, deserialize_with = "deserialize_camera_sync")]
                sync: Option<CameraSync>,
            }
            serde_json::from_str::<Holder>(raw).unwrap().sync
        };
        assert_eq!(read("{}"), None);
        assert_eq!(read(r#"{"sync":null}"#), None);
        assert_eq!(read(r#"{"sync":{"version":9,"segments":[]}}"#), None);
        assert_eq!(
            read(
                r#"{"sync":{"version":1,"segments":[{"screen_ms":0,"camera_ms":0,"duration_ms":0}]}}"#
            ),
            None
        );
        let ok = read(
            r#"{"sync":{"version":1,"segments":[{"screen_ms":250,"camera_ms":0,"duration_ms":900}]}}"#,
        )
        .unwrap();
        assert_eq!(ok.first_frame_offset_ms(), Some(250.0));
    }

    #[test]
    fn frame_plan_matches_the_edit_and_runs_cover_every_frame() {
        let ramps = [crate::SpeedRamp {
            id: "r".into(),
            start_ms: 2600,
            end_ms: 3200,
            speed: 2.0,
        }];
        let edl = EditDecisionList::build_with_ramps(0, 4000, &[[1000, 1500]], 1.0, &ramps);
        let plan = FramePlan::new(&edl, 30);
        assert_eq!(plan.total_frames, 96);
        assert_eq!(plan.segments.last().unwrap().end_frame, plan.total_frames);
        let s = sync();
        let runs = camera_runs(Some(&s), &plan);
        assert_eq!(runs.first().unwrap().first_frame, 0);
        assert_eq!(runs.last().unwrap().end_frame, plan.total_frames);
        for pair in runs.windows(2) {
            assert_eq!(pair[0].end_frame, pair[1].first_frame);
        }
        for seg in &plan.segments {
            for frame in seg.first_frame..seg.end_frame {
                let src = plan.source_ms(seg, frame);
                let want = camera_time_ms(Some(&s), src);
                let run = runs
                    .iter()
                    .find(|r| frame >= r.first_frame && frame < r.end_frame)
                    .unwrap();
                let got = if run.live {
                    run.camera_ms + (frame - run.first_frame) as f64 * 1000.0 / 30.0 * run.speed
                } else {
                    run.camera_ms
                };
                assert!(
                    (got - want.camera_ms).abs() < 1e-6,
                    "frame {frame}: {got} vs {want:?}"
                );
            }
        }
        assert!(camera_runs(None, &plan).iter().all(|r| r.live));
    }

    fn golden_cases() -> (CameraSync, EditDecisionList, Vec<f64>) {
        let mut s = sync();
        s.segments.push(CameraSegment {
            screen_ms: 5051.5,
            camera_ms: 3800.0,
            duration_ms: 3949.0,
        });
        let ramps = [crate::SpeedRamp {
            id: "ramp".into(),
            start_ms: 5500,
            end_ms: 7000,
            speed: 2.0,
        }];
        let edl = EditDecisionList::build_with_ramps(0, 9000, &[[3000, 3600]], 1.0, &ramps);
        let probes = vec![
            -10.0, 0.0, 399.0, 400.0, 1000.0, 2199.0, 2200.0, 2300.0, 2549.9, 2550.0, 3000.0,
            4549.0, 4550.0, 5000.0, 5051.5, 6000.0, 8999.0, 9000.0, 12000.0,
        ];
        (s, edl, probes)
    }

    fn golden_doc() -> serde_json::Value {
        use serde_json::json;
        let (s, edl, probes) = golden_cases();
        let probe = |sync: Option<&CameraSync>| -> Vec<serde_json::Value> {
            probes
                .iter()
                .map(|&t| {
                    let at = camera_time_ms(sync, t);
                    json!({"screen_ms": t, "segment": at.segment, "camera_ms": at.camera_ms, "live": at.live})
                })
                .collect()
        };
        let plan = FramePlan::new(&edl, 30);
        let runs: Vec<serde_json::Value> = camera_runs(Some(&s), &plan)
            .iter()
            .map(|r| {
                json!({"first_frame": r.first_frame, "end_frame": r.end_frame,
                       "camera_ms": r.camera_ms, "speed": r.speed, "live": r.live})
            })
            .collect();
        json!({
            "sync": s,
            "trim": {"start_ms": 0, "end_ms": 9000, "cuts": [[3000, 3600]], "speed": 1.0,
                     "speed_ramps": [{"id": "ramp", "start_ms": 5500, "end_ms": 7000, "speed": 2.0}]},
            "fps": 30,
            "probes": probe(Some(&s)),
            "legacy_probes": probe(None),
            "total_frames": plan.total_frames,
            "runs": runs,
        })
    }

    #[test]
    fn golden_fixture_matches_this_implementation() {
        let raw = include_str!("../../../tests/fixtures/camera-sync-golden.json");
        let stored: serde_json::Value = serde_json::from_str(raw).unwrap();
        assert_close("golden", &stored, &golden_doc());
    }

    fn assert_close(path: &str, a: &serde_json::Value, b: &serde_json::Value) {
        use serde_json::Value;
        match (a, b) {
            (Value::Number(x), Value::Number(y)) => {
                let (x, y) = (x.as_f64().unwrap(), y.as_f64().unwrap());
                assert!((x - y).abs() < 1e-9, "{path}: {x} vs {y}");
            }
            (Value::Array(x), Value::Array(y)) => {
                assert_eq!(x.len(), y.len(), "{path} length");
                for (i, (x, y)) in x.iter().zip(y).enumerate() {
                    assert_close(&format!("{path}[{i}]"), x, y);
                }
            }
            (Value::Object(x), Value::Object(y)) => {
                assert_eq!(x.len(), y.len(), "{path} keys");
                for (k, v) in x {
                    assert_close(&format!("{path}.{k}"), v, &y[k]);
                }
            }
            _ => assert_eq!(a, b, "{path}"),
        }
    }

    /// Rewrites `tests/fixtures/camera-sync-golden.json`:
    /// `cargo test -p reaper-scene bless_camera_sync_golden -- --ignored`, then `bun run fmt`.
    #[test]
    #[ignore]
    fn bless_camera_sync_golden() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures/camera-sync-golden.json");
        std::fs::write(
            &path,
            serde_json::to_string_pretty(&golden_doc()).unwrap() + "\n",
        )
        .unwrap();
    }
}
