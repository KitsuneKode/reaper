//! Output formats shared by the studio preview (`src/lib/format.ts`), the GPU export
//! (`reaper-render`) and the ffmpeg fallback (`export.rs`): canvas size, where the screen
//! frame sits, how much of the recording a reframed vertical shows, the platform safe area
//! and where the "Shot on REAPER" mark goes. `tests/fixtures/format-golden.json` pins both
//! implementations to the same numbers.

use crate::project::{VideoProject, WebcamConfig};

pub const BROWSER_BAR_RATIO: f64 = 0.026;

pub const WATERMARK_PNG: &[u8] = include_bytes!("../../../assets/watermark/shot-on-reaper.png");
pub const WATERMARK_SIZE: (u32, u32) = (502, 148);
pub const WATERMARK_HEIGHT: f64 = 0.06;
pub const WATERMARK_MARGIN: f64 = 0.022;

pub const STACK_CAMERA_SHARE: f64 = 0.38;
pub const STACK_GAP: f64 = 0.012;

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn right(&self) -> f64 {
        self.x + self.w
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.h
    }

    pub fn intersects(&self, other: &Rect) -> bool {
        self.x < other.right()
            && other.x < self.right()
            && self.y < other.bottom()
            && other.y < self.bottom()
    }

    fn scaled(&self, k: f64) -> Rect {
        Rect {
            x: (self.x * k).round(),
            y: (self.y * k).round(),
            w: to_even(self.w * k),
            h: to_even(self.h * k),
        }
    }
}

/// Fractions of the canvas a platform's own buttons and captions cover.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SafeInsets {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}

/// Approximate UI zones of the short-form players at 1080×1920, from each platform's
/// creative guidance (none publishes exact pixels; they move between app versions).
pub fn safe_insets(format: Option<&str>) -> Option<SafeInsets> {
    let insets = |top, right, bottom, left| SafeInsets {
        top,
        right,
        bottom,
        left,
    };
    match format? {
        "reels" => Some(insets(0.11, 0.12, 0.2, 0.055)),
        "tiktok" => Some(insets(0.07, 0.13, 0.2, 0.055)),
        "shorts" => Some(insets(0.1, 0.13, 0.2, 0.055)),
        _ => None,
    }
}

fn to_even(v: f64) -> f64 {
    ((v / 2.0).floor() * 2.0).max(2.0)
}

pub fn base_canvas(aspect: &str) -> Option<(u32, u32)> {
    match aspect.trim() {
        "16:9" => Some((1920, 1080)),
        "21:9" => Some((2560, 1080)),
        "4:3" => Some((1440, 1080)),
        "1:1" => Some((1080, 1080)),
        "4:5" => Some((1080, 1350)),
        "9:16" => Some((1080, 1920)),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reframe {
    Fit,
    Follow,
}

impl Reframe {
    pub fn parse(raw: &str) -> Self {
        if raw == "follow" {
            Self::Follow
        } else {
            Self::Fit
        }
    }
}

/// Where everything sits on one output canvas.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Layout {
    pub out_w: u32,
    pub out_h: u32,
    pub pad: f64,
    pub frame: Rect,
    pub bar_h: f64,
    /// Share of the recording's width and height the frame shows before any zoom;
    /// below 1 on one axis when a reframed vertical crops a wide recording.
    pub view: (f64, f64),
    /// The camera panel above the screen when the webcam is stacked.
    pub camera: Option<Rect>,
    pub safe: Rect,
    /// Output pixels per preview pixel.
    pub scale: f64,
}

pub struct LayoutInput<'a> {
    pub width: u32,
    pub height: u32,
    pub padding: f64,
    pub aspect: &'a str,
    pub browser_bar: bool,
    pub reframe: Reframe,
    pub stacked_camera: bool,
    pub format: Option<&'a str>,
}

impl<'a> LayoutInput<'a> {
    pub fn of(project: &'a VideoProject) -> Self {
        Self {
            width: project.width,
            height: project.height,
            padding: project.frame.padding,
            aspect: &project.frame.aspect,
            browser_bar: project.frame.browser_bar,
            reframe: Reframe::parse(&project.frame.reframe),
            stacked_camera: is_stacked(&project.webcam),
            format: project.format.as_deref(),
        }
    }
}

pub fn is_stacked(webcam: &WebcamConfig) -> bool {
    webcam.enabled && webcam.layout == "stack"
}

pub fn safe_rect(out_w: f64, out_h: f64, format: Option<&str>) -> Rect {
    match safe_insets(format) {
        None => Rect {
            x: 0.0,
            y: 0.0,
            w: out_w,
            h: out_h,
        },
        Some(i) => {
            let x = (i.left * out_w).round();
            let y = (i.top * out_h).round();
            Rect {
                x,
                y,
                w: out_w - x - (i.right * out_w).round(),
                h: out_h - y - (i.bottom * out_h).round(),
            }
        }
    }
}

/// The preview's geometry: the canvas at its base size (1920×1080 for 16:9, the padded
/// recording for Auto).
pub fn base_layout(input: &LayoutInput<'_>) -> Layout {
    let src_w = f64::from((input.width.max(1) / 2 * 2).max(320));
    let src_h = f64::from((input.height.max(1) / 2 * 2).max(180));
    let pad = (input.padding.round().clamp(0.0, 180.0) / 2.0).floor() * 2.0;
    let bar = input.browser_bar;
    let Some((base_w, base_h)) = base_canvas(input.aspect) else {
        let bar_h = if bar {
            (src_w * BROWSER_BAR_RATIO).round()
        } else {
            0.0
        };
        let out_w = to_even(src_w + pad * 2.0);
        let out_h = to_even(src_h + bar_h + pad * 2.0);
        return Layout {
            out_w: out_w as u32,
            out_h: out_h as u32,
            pad,
            frame: Rect {
                x: pad,
                y: pad + bar_h,
                w: src_w,
                h: src_h,
            },
            bar_h,
            view: (1.0, 1.0),
            camera: None,
            safe: safe_rect(out_w, out_h, input.format),
            scale: 1.0,
        };
    };
    let (out_w, out_h) = (f64::from(base_w), f64::from(base_h));
    let mut area = Rect {
        x: pad,
        y: pad,
        w: (out_w - pad * 2.0).max(2.0),
        h: (out_h - pad * 2.0).max(2.0),
    };
    let camera = input.stacked_camera.then(|| {
        let cam_h = to_even(area.h * STACK_CAMERA_SHARE);
        let gap = to_even((out_h * STACK_GAP).max(8.0));
        let cam = Rect {
            x: area.x,
            y: area.y,
            w: area.w,
            h: cam_h,
        };
        area.y += cam_h + gap;
        area.h = (area.h - cam_h - gap).max(2.0);
        cam
    });
    let (frame_w, frame_h, bar_h) = match input.reframe {
        Reframe::Follow => {
            let frame_w = to_even(area.w);
            let bar_h = if bar {
                (frame_w * BROWSER_BAR_RATIO).round()
            } else {
                0.0
            };
            (frame_w, to_even(area.h - bar_h), bar_h)
        }
        Reframe::Fit => {
            let chrome = if bar { src_w * BROWSER_BAR_RATIO } else { 0.0 };
            let fit = (area.w / src_w).min(area.h / (src_h + chrome));
            let frame_w = to_even(src_w * fit);
            let bar_h = if bar {
                (frame_w * BROWSER_BAR_RATIO).round()
            } else {
                0.0
            };
            let frame_h = to_even(area.h - bar_h).min(to_even(frame_w * src_h / src_w + 1.0));
            (frame_w, frame_h, bar_h)
        }
    };
    let frame = Rect {
        x: area.x + ((area.w - frame_w) / 2.0).round(),
        y: area.y + ((area.h - frame_h - bar_h) / 2.0).round() + bar_h,
        w: frame_w,
        h: frame_h,
    };
    let view = if input.reframe == Reframe::Fit {
        (1.0, 1.0)
    } else {
        let frame_aspect = frame_w / frame_h;
        let src_aspect = src_w / src_h;
        if src_aspect > frame_aspect {
            (frame_aspect / src_aspect, 1.0)
        } else {
            (1.0, src_aspect / frame_aspect)
        }
    };
    Layout {
        out_w: base_w,
        out_h: base_h,
        pad,
        frame,
        bar_h,
        view,
        camera,
        safe: safe_rect(out_w, out_h, input.format),
        scale: 1.0,
    }
}

/// The export's geometry: the preview's, scaled. `out_height` is the canvas height for a
/// fixed aspect (1440 or 2160 for long-form YouTube) and the largest recording height for
/// Auto, where the canvas follows the recording.
/// The output height an export asks `export_layout` for. A format sets the canvas height;
/// a fixed aspect without one follows the recording's own resolution (a 1440p take gives
/// a 1440p-class canvas, up to 4K) unless `max_height` caps the short side; Auto scales
/// down to `max_height` only.
pub fn export_out_height(
    input: &LayoutInput<'_>,
    canvas_height: Option<u32>,
    max_height: Option<u32>,
) -> Option<u32> {
    let Some((_, base_h)) = base_canvas(input.aspect) else {
        return max_height;
    };
    if canvas_height.is_some() || input.format.is_some() {
        return canvas_height;
    }
    let short = f64::from(input.width.min(input.height)).clamp(1080.0, 2160.0);
    let cap = max_height
        .filter(|&h| h >= 240)
        .map_or(2160.0, |h| f64::from(h).max(1080.0));
    let k = short.min(cap) / 1080.0;
    (k > 1.0).then(|| to_even(f64::from(base_h) * k) as u32)
}

pub fn export_layout(input: &LayoutInput<'_>, out_height: Option<u32>) -> Layout {
    let base = base_layout(input);
    let k = match (base_canvas(input.aspect), out_height.filter(|&h| h >= 240)) {
        (Some(_), Some(h)) => to_even(f64::from(h)) / f64::from(base.out_h),
        (None, Some(h)) if f64::from(h) < base.frame.h => to_even(f64::from(h)) / base.frame.h,
        _ => 1.0,
    };
    if (k - 1.0).abs() < 1e-9 {
        return base;
    }
    let out_w = to_even(f64::from(base.out_w) * k);
    let out_h = to_even(f64::from(base.out_h) * k);
    Layout {
        out_w: out_w as u32,
        out_h: out_h as u32,
        pad: (base.pad * k).round(),
        frame: base.frame.scaled(k),
        bar_h: (base.bar_h * k).round(),
        view: base.view,
        camera: base.camera.map(|c| c.scaled(k)),
        safe: safe_rect(out_w, out_h, input.format),
        scale: k,
    }
}

/// The webcam bubble's resting square, kept inside `bounds` (the safe area on short-form
/// formats) and anchored to its nearest canvas corner so a shrink keeps that corner still.
/// `scale` is the layout's output pixels per preview pixel, so the edge margin grows with it.
pub fn bubble_rect(
    out_w: f64,
    out_h: f64,
    bounds: Rect,
    webcam: &WebcamConfig,
    shrink: f64,
    scale: f64,
) -> Rect {
    const MARGIN: f64 = 8.0;
    let margin = MARGIN * scale.max(0.0);
    let full = (out_h * webcam.size.clamp(0.1, 0.36)).round();
    let place = |fraction: f64, extent: f64, lo: f64, span: f64| {
        (fraction * extent - full / 2.0)
            .min(lo + span - full - margin)
            .max(lo + margin)
    };
    let fx = place(webcam.x, out_w, bounds.x, bounds.w);
    let fy = place(webcam.y, out_h, bounds.y, bounds.h);
    let size = full * shrink.clamp(0.2, 1.0);
    Rect {
        x: if fx + full / 2.0 > out_w / 2.0 {
            fx + full - size
        } else {
            fx
        },
        y: if fy + full / 2.0 > out_h / 2.0 {
            fy + full - size
        } else {
            fy
        },
        w: size,
        h: size,
    }
}

/// The mark's box, bottom-right inside the safe area, sized from the canvas's short side.
pub fn watermark_rect(out_w: f64, out_h: f64, safe: Rect) -> Rect {
    let unit = out_w.min(out_h);
    let h = (unit * WATERMARK_HEIGHT).round().max(2.0);
    let w = (h * f64::from(WATERMARK_SIZE.0) / f64::from(WATERMARK_SIZE.1)).round();
    let margin = (unit * WATERMARK_MARGIN).round();
    Rect {
        x: safe.right() - margin - w,
        y: safe.bottom() - margin - h,
        w,
        h,
    }
}

/// The mark's place in an export: [`watermark_rect`], stepped left of the webcam bubble's
/// resting place when the two would touch (or above it when there is no room on the left).
/// It reads only the project, never the clock, so the mark never moves mid-video.
pub fn mark_rect(out_w: f64, out_h: f64, safe: Rect, webcam: &WebcamConfig, scale: f64) -> Rect {
    let mark = watermark_rect(out_w, out_h, safe);
    if !webcam.enabled || is_stacked(webcam) {
        return mark;
    }
    let cam = bubble_rect(out_w, out_h, safe, webcam, 1.0, scale);
    let gap = (out_w.min(out_h) * WATERMARK_MARGIN).round();
    let around = Rect {
        x: cam.x - gap,
        y: cam.y - gap,
        w: cam.w + gap * 2.0,
        h: cam.h + gap * 2.0,
    };
    if !around.intersects(&mark) {
        return mark;
    }
    let left = (cam.x - gap - mark.w).floor();
    if left >= safe.x + gap {
        return Rect { x: left, ..mark };
    }
    Rect {
        y: (cam.y - gap - mark.h).floor().max(safe.y + gap),
        ..mark
    }
}

/// Moves a caption box up until it clears the mark; captions always win the bottom edge's
/// readability, the mark never covers them.
pub fn lift_clear_of(caption: Rect, mark: Option<Rect>, gap: f64) -> Rect {
    match mark {
        Some(m) if caption.intersects(&m) => Rect {
            y: m.y - gap - caption.h,
            ..caption
        },
        _ => caption,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct Golden {
        layouts: Vec<LayoutCase>,
    }

    #[derive(Deserialize)]
    struct LayoutCase {
        width: u32,
        height: u32,
        padding: f64,
        aspect: String,
        browser_bar: bool,
        reframe: String,
        stacked: bool,
        format: Option<String>,
        out_height: Option<u32>,
        expect: Expect,
    }

    #[derive(Deserialize)]
    struct Expect {
        out: [u32; 2],
        frame: [f64; 4],
        bar_h: f64,
        view: [f64; 2],
        camera: Option<[f64; 4]>,
        safe: [f64; 4],
        watermark: [f64; 4],
        mark_beside_camera: [f64; 4],
    }

    fn golden_camera(stacked: bool) -> WebcamConfig {
        WebcamConfig {
            enabled: true,
            layout: if stacked { "stack" } else { "bubble" }.into(),
            x: 0.88,
            y: 0.8,
            size: 0.2,
            ..WebcamConfig::default()
        }
    }

    fn arr(r: Rect) -> [f64; 4] {
        [r.x, r.y, r.w, r.h]
    }

    #[test]
    fn layouts_match_the_golden_fixture_shared_with_the_preview() {
        let golden: Golden =
            serde_json::from_str(include_str!("../../../tests/fixtures/format-golden.json"))
                .expect("format golden parses");
        assert!(golden.layouts.len() >= 12);
        for case in &golden.layouts {
            let input = LayoutInput {
                width: case.width,
                height: case.height,
                padding: case.padding,
                aspect: &case.aspect,
                browser_bar: case.browser_bar,
                reframe: Reframe::parse(&case.reframe),
                stacked_camera: case.stacked,
                format: case.format.as_deref(),
            };
            let l = export_layout(&input, case.out_height);
            let label = format!("{} {} {:?}", case.aspect, case.reframe, case.out_height);
            assert_eq!([l.out_w, l.out_h], case.expect.out, "{label}");
            assert_eq!(arr(l.frame), case.expect.frame, "{label}");
            assert_eq!(l.bar_h, case.expect.bar_h, "{label}");
            assert!((l.view.0 - case.expect.view[0]).abs() < 1e-12, "{label}");
            assert!((l.view.1 - case.expect.view[1]).abs() < 1e-12, "{label}");
            assert_eq!(l.camera.map(arr), case.expect.camera, "{label}");
            assert_eq!(arr(l.safe), case.expect.safe, "{label}");
            let (w, h) = (f64::from(l.out_w), f64::from(l.out_h));
            assert_eq!(
                arr(watermark_rect(w, h, l.safe)),
                case.expect.watermark,
                "{label}"
            );
            let beside = mark_rect(w, h, l.safe, &golden_camera(case.stacked), 1.0);
            assert_eq!(arr(beside), case.expect.mark_beside_camera, "{label}");
        }
    }

    #[test]
    fn the_bubble_margin_grows_with_the_export_scale() {
        let corner = WebcamConfig {
            x: 1.0,
            y: 1.0,
            ..golden_camera(false)
        };
        let whole = |w: f64, h: f64| Rect {
            x: 0.0,
            y: 0.0,
            w,
            h,
        };
        let base = bubble_rect(1920.0, 1080.0, whole(1920.0, 1080.0), &corner, 1.0, 1.0);
        let big = bubble_rect(3840.0, 2160.0, whole(3840.0, 2160.0), &corner, 1.0, 2.0);
        assert_eq!(1920.0 - base.right(), 8.0);
        assert_eq!(
            [big.x, big.y, big.w, big.h],
            [base.x * 2.0, base.y * 2.0, base.w * 2.0, base.h * 2.0]
        );
    }

    #[test]
    fn the_mark_steps_aside_for_the_webcam_bubble_and_never_moves_for_a_stacked_camera() {
        let safe = Rect {
            x: 0.0,
            y: 0.0,
            w: 1920.0,
            h: 1080.0,
        };
        let home = watermark_rect(1920.0, 1080.0, safe);
        let corner = golden_camera(false);
        let cam = bubble_rect(1920.0, 1080.0, safe, &corner, 1.0, 1.0);
        let moved = mark_rect(1920.0, 1080.0, safe, &corner, 1.0);
        assert!(!moved.intersects(&cam));
        assert_eq!(moved.y, home.y);
        assert!(moved.right() < cam.x);
        let far = WebcamConfig {
            x: 0.1,
            y: 0.15,
            ..corner.clone()
        };
        assert_eq!(mark_rect(1920.0, 1080.0, safe, &far, 1.0), home);
        assert_eq!(
            mark_rect(1920.0, 1080.0, safe, &golden_camera(true), 1.0),
            home
        );
        let off = WebcamConfig {
            enabled: false,
            ..corner.clone()
        };
        assert_eq!(mark_rect(1920.0, 1080.0, safe, &off, 1.0), home);
        let narrow = Rect {
            x: 0.0,
            y: 0.0,
            w: 1080.0,
            h: 1920.0,
        };
        let wide_cam = WebcamConfig {
            x: 0.5,
            y: 0.95,
            size: 0.36,
            ..corner
        };
        let lifted = mark_rect(1080.0, 1920.0, narrow, &wide_cam, 1.0);
        let cam = bubble_rect(1080.0, 1920.0, narrow, &wide_cam, 1.0, 1.0);
        assert!(!lifted.intersects(&cam));
    }

    #[test]
    fn fixed_canvases_land_at_their_exact_size_at_every_resolution() {
        let input = |aspect| LayoutInput {
            width: 2560,
            height: 1440,
            padding: 48.0,
            aspect,
            browser_bar: false,
            reframe: Reframe::Fit,
            stacked_camera: false,
            format: None,
        };
        for (aspect, h, size) in [
            ("16:9", None, (1920, 1080)),
            ("16:9", Some(1440), (2560, 1440)),
            ("16:9", Some(2160), (3840, 2160)),
            ("9:16", None, (1080, 1920)),
            ("4:5", None, (1080, 1350)),
            ("1:1", None, (1080, 1080)),
        ] {
            let l = export_layout(&input(aspect), h);
            assert_eq!((l.out_w, l.out_h), size, "{aspect} {h:?}");
            assert!(l.frame.right() <= f64::from(l.out_w));
            assert!(l.frame.bottom() <= f64::from(l.out_h));
        }
        let auto = export_layout(&input("auto"), Some(1080));
        assert_eq!((auto.out_w, auto.out_h), (1992, 1152));
        assert_eq!(auto.frame.h, 1080.0);
    }

    #[test]
    fn follow_fills_the_frame_and_crops_a_window_of_the_frame_aspect() {
        let input = LayoutInput {
            width: 1920,
            height: 1080,
            padding: 0.0,
            aspect: "9:16",
            browser_bar: false,
            reframe: Reframe::Follow,
            stacked_camera: false,
            format: Some("reels"),
        };
        let l = base_layout(&input);
        assert_eq!(arr(l.frame), [0.0, 0.0, 1080.0, 1920.0]);
        let crop_px_w = l.view.0 * 1920.0;
        assert!((crop_px_w / (l.view.1 * 1080.0) - 1080.0 / 1920.0).abs() < 1e-9);
    }

    #[test]
    fn short_form_safe_areas_keep_the_mark_and_bubble_off_the_platform_ui() {
        for format in ["reels", "tiktok", "shorts"] {
            let safe = safe_rect(1080.0, 1920.0, Some(format));
            let insets = safe_insets(Some(format)).expect("short-form insets");
            assert!(safe.right() <= 1080.0 * (1.0 - insets.right) + 0.5);
            assert!(safe.bottom() <= 1920.0 * (1.0 - insets.bottom) + 0.5);
            let mark = watermark_rect(1080.0, 1920.0, safe);
            assert!(mark.x >= safe.x && mark.right() <= safe.right());
            assert!(mark.y >= safe.y && mark.bottom() <= safe.bottom());
            let cam = WebcamConfig {
                enabled: true,
                x: 0.98,
                y: 0.98,
                ..WebcamConfig::default()
            };
            let bubble = bubble_rect(1080.0, 1920.0, safe, &cam, 1.0, 1.0);
            assert!(bubble.right() <= safe.right() && bubble.bottom() <= safe.bottom());
        }
        assert_eq!(safe_rect(1920.0, 1080.0, Some("youtube-4k")).w, 1920.0);
    }

    #[test]
    fn captions_lift_above_the_mark_only_when_they_overlap() {
        let mark = Rect {
            x: 1600.0,
            y: 990.0,
            w: 220.0,
            h: 65.0,
        };
        let wide = Rect {
            x: 200.0,
            y: 980.0,
            w: 1500.0,
            h: 60.0,
        };
        assert_eq!(lift_clear_of(wide, Some(mark), 10.0).bottom(), 980.0);
        let narrow = Rect { w: 600.0, ..wide };
        assert_eq!(lift_clear_of(narrow, Some(mark), 10.0), narrow);
        assert_eq!(lift_clear_of(wide, None, 10.0), wide);
    }

    #[test]
    fn bundled_watermark_matches_its_declared_size() {
        let png = WATERMARK_PNG;
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        let w = u32::from_be_bytes([png[16], png[17], png[18], png[19]]);
        let h = u32::from_be_bytes([png[20], png[21], png[22], png[23]]);
        assert_eq!((w, h), WATERMARK_SIZE);
    }

    /// Rewrites `tests/fixtures/format-golden.json` from these implementations:
    /// `cargo test -p reaper-core bless_format_golden -- --ignored`, then `bun run fmt`.
    #[test]
    #[ignore]
    fn bless_format_golden() {
        use reaper_scene::{ReframeTrack, SceneCursorSample, SceneZoom};
        use serde_json::json;
        type Case<'a> = (
            u32,
            u32,
            f64,
            &'a str,
            bool,
            &'a str,
            bool,
            Option<&'a str>,
            Option<u32>,
        );
        let cases: &[Case<'_>] = &[
            (1920, 1080, 48.0, "auto", false, "fit", false, None, None),
            (1920, 1080, 48.0, "auto", true, "fit", false, None, None),
            (
                3440,
                1440,
                48.0,
                "auto",
                false,
                "fit",
                false,
                None,
                Some(1080),
            ),
            (
                2560,
                1440,
                64.0,
                "16:9",
                false,
                "fit",
                false,
                Some("youtube-1080"),
                None,
            ),
            (
                2560,
                1440,
                64.0,
                "16:9",
                false,
                "fit",
                false,
                Some("youtube-1440"),
                Some(1440),
            ),
            (
                2560,
                1440,
                64.0,
                "16:9",
                true,
                "fit",
                false,
                Some("youtube-4k"),
                Some(2160),
            ),
            (
                1920,
                1080,
                48.0,
                "1:1",
                false,
                "fit",
                false,
                Some("feed"),
                None,
            ),
            (
                1920,
                1080,
                48.0,
                "4:5",
                false,
                "fit",
                false,
                Some("linkedin-portrait"),
                None,
            ),
            (
                1366,
                768,
                22.0,
                "4:5",
                false,
                "follow",
                false,
                Some("linkedin-portrait"),
                None,
            ),
            (
                1920,
                1080,
                0.0,
                "9:16",
                false,
                "follow",
                false,
                Some("reels"),
                None,
            ),
            (
                1920,
                1080,
                0.0,
                "9:16",
                true,
                "follow",
                false,
                Some("tiktok"),
                None,
            ),
            (
                1920,
                1080,
                40.0,
                "9:16",
                false,
                "fit",
                false,
                Some("shorts"),
                None,
            ),
            (
                1920,
                1080,
                0.0,
                "9:16",
                false,
                "follow",
                true,
                Some("reels"),
                None,
            ),
            (
                1920,
                1080,
                32.0,
                "9:16",
                false,
                "fit",
                true,
                Some("shorts"),
                None,
            ),
            (
                1080,
                1920,
                48.0,
                "16:9",
                false,
                "follow",
                false,
                Some("youtube-1080"),
                None,
            ),
        ];
        let rect = |r: Rect| json!([r.x, r.y, r.w, r.h]);
        let layouts: Vec<_> = cases
            .iter()
            .map(
                |&(width, height, padding, aspect, bar, reframe, stacked, format, out_h)| {
                    let input = LayoutInput {
                        width,
                        height,
                        padding,
                        aspect,
                        browser_bar: bar,
                        reframe: Reframe::parse(reframe),
                        stacked_camera: stacked,
                        format,
                    };
                    let l = export_layout(&input, out_h);
                    let (w, h) = (f64::from(l.out_w), f64::from(l.out_h));
                    let mark = watermark_rect(w, h, l.safe);
                    let beside = mark_rect(w, h, l.safe, &golden_camera(stacked), 1.0);
                    json!({
                        "width": width, "height": height, "padding": padding, "aspect": aspect,
                        "browser_bar": bar, "reframe": reframe, "stacked": stacked,
                        "format": format, "out_height": out_h,
                        "expect": {
                            "out": [l.out_w, l.out_h], "frame": rect(l.frame), "bar_h": l.bar_h,
                            "view": [l.view.0, l.view.1], "camera": l.camera.map(rect),
                            "safe": rect(l.safe), "watermark": rect(mark),
                            "mark_beside_camera": rect(beside),
                        }
                    })
                },
            )
            .collect();
        let zooms = vec![SceneZoom {
            id: "z1".into(),
            start_ms: 2400,
            end_ms: 4200,
            target_x: 0.82,
            target_y: 0.3,
            scale: 1.8,
            easing: "smooth".into(),
            instant: false,
        }];
        let samples: Vec<SceneCursorSample> = (0..=60u64)
            .map(|i| {
                let t = i as f64 / 60.0;
                SceneCursorSample {
                    t_ms: i * 100,
                    x: 0.5 + 0.45 * (t * 9.0).sin(),
                    y: 0.5 + 0.4 * (t * 5.0).cos(),
                    clicked: i % 17 == 0,
                    shape: None,
                }
            })
            .collect();
        let reframe: Vec<_> = [((1080.0 / 1920.0) / (1920.0 / 1080.0), 1.0), (1.0, 0.5)]
            .iter()
            .map(|&view| {
                let track = ReframeTrack::build(300, 6000, &zooms, &samples, view);
                let probes: Vec<_> = [
                    0.0, 300.0, 310.0, 1234.5, 2500.0, 3000.0, 4100.0, 5999.0, 9000.0,
                ]
                .iter()
                .map(|&t| {
                    let (x, y) = track.at(t);
                    json!({"t_ms": t, "x": x, "y": y})
                })
                .collect();
                json!({
                    "start_ms": 300, "end_ms": 6000, "view": [view.0, view.1],
                    "zooms": zooms, "samples": samples, "probes": probes,
                })
            })
            .collect();
        let doc = json!({ "layouts": layouts, "reframe": reframe });
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures/format-golden.json");
        std::fs::write(
            &path,
            serde_json::to_string_pretty(&doc).expect("json") + "\n",
        )
        .expect("write golden");
    }
}
