//! Redactions on a take, in source space (docs/ANNOTATIONS.md, "Redaction in source space").
//!
//! A redaction replaces the recording's pixels before anything samples them, so a zoom, the
//! shutter or a reframe crop can never read a hidden pixel. Every renderer uses the cells
//! defined here: the recording is split into a grid from MARK_SPEC (in the pixels of the
//! original recording, aligned to the picture, never to the box); pixelate shows each cell's
//! average, blur smooths between cell averages, solid is black. Within one frame, pixelate and
//! blur go first and solid last.

use crate::project::VideoProject;
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RedactStyle {
    Pixelate,
    Blur,
    Solid,
}

impl RedactStyle {
    /// As the studio reads it (`redactStyleOf`): the style, else the legacy `text`, else pixelate.
    fn of(style: Option<&str>, text: Option<&str>) -> Self {
        let named = |s: &str| match s {
            "pixelate" => Some(Self::Pixelate),
            "blur" => Some(Self::Blur),
            "solid" => Some(Self::Solid),
            _ => None,
        };
        style
            .and_then(named)
            .or_else(|| text.and_then(named))
            .unwrap_or(Self::Pixelate)
    }
}

/// One redaction ready to draw.
#[derive(Debug, Clone, PartialEq)]
pub struct Redaction {
    pub id: String,
    /// `[x0, y0, x1, y1]`, fractions of the recorded picture, ordered and inside 0–1.
    pub rect: [f64; 4],
    pub style: RedactStyle,
    /// The span on the source clock, snapped outward to whole frames and padded by one more
    /// on each side, so decoder timing can never let the first or last frame slip through.
    pub from_ms: f64,
    pub to_ms: f64,
    pub monitor: Option<String>,
}

impl Redaction {
    pub fn active_at(&self, source_ms: f64) -> bool {
        source_ms >= self.from_ms && source_ms < self.to_ms
    }

    /// Whether it covers the picture of `monitor` (`None`: a single-screen take). A
    /// redaction with no monitor covers every picture.
    pub fn applies_to(&self, monitor: Option<&str>) -> bool {
        match (&self.monitor, monitor) {
            (Some(own), Some(m)) => own == m,
            _ => true,
        }
    }

    /// The covered pixels of a `w`×`h` picture, rounded outward: `[x0, y0, x1, y1)`.
    pub fn pixels(&self, w: u32, h: u32) -> [u32; 4] {
        let [x0, y0, x1, y1] = self.rect;
        let lo = |f: f64, n: u32| ((f * f64::from(n)).floor().max(0.0) as u32).min(n);
        let hi = |f: f64, n: u32| ((f * f64::from(n)).ceil().max(0.0) as u32).min(n);
        [lo(x0, w), lo(y0, h), hi(x1, w), hi(y1, h)]
    }
}

/// Redactions of `project`, ordered for drawing: pixelate and blur, then solid.
/// Marks of other kinds, zero-size boxes and empty spans are left out.
pub fn redactions_of(project: &VideoProject) -> Vec<Redaction> {
    let fps = f64::from(project.fps.max(1));
    let frame_ms = 1000.0 / fps;
    let mut out: Vec<Redaction> = project
        .annotations
        .iter()
        .filter(|a| a.mark.kind == "blur" && a.end_ms > a.start_ms)
        .filter_map(|a| {
            let m = &a.mark;
            let c = |v: f64| {
                if v.is_finite() {
                    v.clamp(0.0, 1.0)
                } else {
                    0.0
                }
            };
            let rect = [
                c(m.x1.min(m.x2)),
                c(m.y1.min(m.y2)),
                c(m.x1.max(m.x2)),
                c(m.y1.max(m.y2)),
            ];
            if rect[2] <= rect[0] || rect[3] <= rect[1] {
                return None;
            }
            let first = (a.start_ms as f64 * fps / 1000.0).floor();
            let last = (a.end_ms as f64 * fps / 1000.0).ceil();
            Some(Redaction {
                id: m.id.clone(),
                rect,
                style: RedactStyle::of(m.redact_style.as_deref(), m.text.as_deref()),
                from_ms: (first - 1.0) * frame_ms,
                to_ms: (last + 1.0) * frame_ms,
                monitor: a.monitor.clone(),
            })
        })
        .collect();
    out.sort_by_key(|r| r.style == RedactStyle::Solid);
    out
}

struct Spec {
    unit_basis: f64,
    unit_min: f64,
    pixelate: (f64, f64),
    blur: (f64, f64),
}

static SPEC: LazyLock<Spec> = LazyLock::new(|| {
    let raw: serde_json::Value =
        serde_json::from_str(include_str!("../../../tests/fixtures/mark-spec.json"))
            .unwrap_or_default();
    let n = |v: &serde_json::Value, fallback: f64| v.as_f64().unwrap_or(fallback);
    let r = &raw["redact"];
    Spec {
        unit_basis: n(&raw["unitBasis"], 1440.0),
        unit_min: n(&raw["unitMin"], 0.75),
        pixelate: (n(&r["pixelateCell"], 20.0), n(&r["pixelateCellMin"], 12.0)),
        blur: (n(&r["blurCoarse"], 24.0), n(&r["blurCoarseMin"], 12.0)),
    }
});

/// Columns and rows of the cell grid for a recording of `rec_w`×`rec_h`, the same counts the
/// screenshot editor uses (`redactionCellSizes`: pixelate, and blur's coarse grid).
pub fn grid(style: RedactStyle, rec_w: u32, rec_h: u32) -> (u32, u32) {
    let s = &*SPEC;
    let (w, h) = (f64::from(rec_w.max(1)), f64::from(rec_h.max(1)));
    let u = (w.max(h) / s.unit_basis).max(s.unit_min);
    let (cell, min) = match style {
        RedactStyle::Blur => s.blur,
        _ => s.pixelate,
    };
    let f = min.max(cell * u);
    let count = |n: f64| ((n / f).round() as u32).max(1);
    (count(w), count(h))
}

/// Where cell `k` of `n` starts in a span of `size` pixels.
pub fn cell_edge(k: u32, n: u32, size: u32) -> u32 {
    ((2 * u64::from(k) * u64::from(size) + u64::from(n)) / (2 * u64::from(n.max(1)))) as u32
}

/// The cell holding pixel `x`.
fn cell_of(x: u32, n: u32, size: u32) -> u32 {
    let mut k = ((u64::from(x) * u64::from(n)) / u64::from(size.max(1))) as u32;
    k = k.min(n - 1);
    while k > 0 && cell_edge(k, n, size) > x {
        k -= 1;
    }
    while k + 1 < n && cell_edge(k + 1, n, size) <= x {
        k += 1;
    }
    k
}

/// The cells a box of pixels `[p0, p1)` touches, as `[c0, c1)`, widened by `extra` on each side.
pub fn cells_over(p0: u32, p1: u32, n: u32, size: u32, extra: u32) -> (u32, u32) {
    let c0 = cell_of(p0, n, size).saturating_sub(extra);
    let c1 = (cell_of(p1.saturating_sub(1).max(p0), n, size) + 1 + extra).min(n);
    (c0, c1)
}

/// How a frame's 4-byte pixels are packed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PixelLayout {
    /// R, G, B, A bytes.
    Rgba8,
    /// One little-endian u32: R in bits 0–9, G 10–19, B 20–29, A 30–31.
    Rgb10a2,
}

impl PixelLayout {
    fn read(self, p: &[u8]) -> [u32; 3] {
        match self {
            Self::Rgba8 => [u32::from(p[0]), u32::from(p[1]), u32::from(p[2])],
            Self::Rgb10a2 => {
                let v = u32::from_le_bytes([p[0], p[1], p[2], p[3]]);
                [v & 0x3ff, (v >> 10) & 0x3ff, (v >> 20) & 0x3ff]
            }
        }
    }

    fn write(self, p: &mut [u8], c: [u32; 3]) {
        match self {
            Self::Rgba8 => {
                p[0] = c[0].min(255) as u8;
                p[1] = c[1].min(255) as u8;
                p[2] = c[2].min(255) as u8;
                p[3] = 255;
            }
            Self::Rgb10a2 => {
                let v =
                    c[0].min(1023) | (c[1].min(1023) << 10) | (c[2].min(1023) << 20) | (3 << 30);
                p.copy_from_slice(&v.to_le_bytes());
            }
        }
    }
}

/// Redacts a decoded `w`×`h` frame in place. `rec_w`×`rec_h` is the original recording, which
/// sets the cell grid whatever size the frame was decoded at.
pub fn redact_frame(
    pixels: &mut [u8],
    w: u32,
    h: u32,
    layout: PixelLayout,
    rec_w: u32,
    rec_h: u32,
    active: &[&Redaction],
) {
    if w == 0 || h == 0 || pixels.len() < (w as usize) * (h as usize) * 4 {
        return;
    }
    for r in active {
        let [x0, y0, x1, y1] = r.pixels(w, h);
        if x1 <= x0 || y1 <= y0 {
            continue;
        }
        if r.style == RedactStyle::Solid {
            for y in y0..y1 {
                for x in x0..x1 {
                    let i = ((y * w + x) * 4) as usize;
                    layout.write(&mut pixels[i..i + 4], [0, 0, 0]);
                }
            }
            continue;
        }
        let (cols, rows) = grid(r.style, rec_w, rec_h);
        let (cols, rows) = (cols.min(w), rows.min(h));
        let blur = r.style == RedactStyle::Blur;
        let extra = u32::from(blur);
        let (cx0, cx1) = cells_over(x0, x1, cols, w, extra);
        let (cy0, cy1) = cells_over(y0, y1, rows, h, extra);
        let (nx, ny) = ((cx1 - cx0) as usize, (cy1 - cy0) as usize);
        let mut avg = vec![[0.0f64; 3]; nx * ny];
        for (j, cy) in (cy0..cy1).enumerate() {
            let (py0, py1) = (cell_edge(cy, rows, h), cell_edge(cy + 1, rows, h));
            for (i, cx) in (cx0..cx1).enumerate() {
                let (px0, px1) = (cell_edge(cx, cols, w), cell_edge(cx + 1, cols, w));
                let mut sum = [0u64; 3];
                for y in py0..py1 {
                    for x in px0..px1 {
                        let o = ((y * w + x) * 4) as usize;
                        let c = layout.read(&pixels[o..o + 4]);
                        for k in 0..3 {
                            sum[k] += u64::from(c[k]);
                        }
                    }
                }
                let n = (u64::from(py1 - py0) * u64::from(px1 - px0)).max(1) as f64;
                avg[j * nx + i] = [sum[0] as f64 / n, sum[1] as f64 / n, sum[2] as f64 / n];
            }
        }
        let cell = |i: usize, j: usize| avg[j.min(ny - 1) * nx + i.min(nx - 1)];
        for y in y0..y1 {
            for x in x0..x1 {
                let c = if blur {
                    let at = |p: u32, n: u32, size: u32, c0: u32, len: usize| {
                        let u = (f64::from(p) + 0.5) * f64::from(n) / f64::from(size) - 0.5;
                        let u = u.clamp(0.0, f64::from(n - 1)) - f64::from(c0);
                        let u = u.clamp(0.0, (len - 1) as f64);
                        let k = u.floor() as usize;
                        (k, u - k as f64)
                    };
                    let (i, tx) = at(x, cols, w, cx0, nx);
                    let (j, ty) = at(y, rows, h, cy0, ny);
                    let (a, b, c, d) = (
                        cell(i, j),
                        cell(i + 1, j),
                        cell(i, j + 1),
                        cell(i + 1, j + 1),
                    );
                    let mut out = [0u32; 3];
                    for k in 0..3 {
                        let top = a[k] + (b[k] - a[k]) * tx;
                        let bottom = c[k] + (d[k] - c[k]) * tx;
                        out[k] = (top + (bottom - top) * ty).round() as u32;
                    }
                    out
                } else {
                    let i = (cell_of(x, cols, w) - cx0) as usize;
                    let j = (cell_of(y, rows, h) - cy0) as usize;
                    cell(i, j).map(|v| v.round() as u32)
                };
                let o = ((y * w + x) * 4) as usize;
                layout.write(&mut pixels[o..o + 4], c);
            }
        }
    }
}

/// Redacts the screen read of the ffmpeg fallback. `input` is a labelled stream whose `t` is
/// the source time minus `at_s` (a read after `setpts=PTS-…/TB`); the chain ends in `[{out}]`.
/// The frames are converted to RGBA first so a crop never rounds to a chroma pair and leaves
/// a sliver of the box.
pub fn ffmpeg_chain(
    list: &[Redaction],
    rec_w: u32,
    rec_h: u32,
    at_s: f64,
    input: &str,
    out: &str,
) -> String {
    let mut parts = vec![format!("[{input}]format=rgba[{out}_0]")];
    let mut cur = format!("{out}_0");
    for (n, r) in list.iter().enumerate() {
        let next = format!("{out}_{}", n + 1);
        let a = r.from_ms / 1000.0 - at_s;
        let b = r.to_ms / 1000.0 - at_s;
        let enable = format!("enable='between(t,{a:.4},{b:.4})'");
        let [x0, y0, x1, y1] = r.pixels(rec_w, rec_h);
        if x1 <= x0 || y1 <= y0 {
            continue;
        }
        let (rw, rh) = (x1 - x0, y1 - y0);
        if r.style == RedactStyle::Solid {
            parts.push(format!(
                "[{cur}]drawbox=x={x0}:y={y0}:w={rw}:h={rh}:color=black:t=fill:{enable}[{next}]"
            ));
        } else {
            let (cols, rows) = grid(r.style, rec_w, rec_h);
            let blur = r.style == RedactStyle::Blur;
            let extra = u32::from(blur);
            let (cx0, cx1) = cells_over(x0, x1, cols, rec_w, extra);
            let (cy0, cy1) = cells_over(y0, y1, rows, rec_h, extra);
            let (gx0, gx1) = (cell_edge(cx0, cols, rec_w), cell_edge(cx1, cols, rec_w));
            let (gy0, gy1) = (cell_edge(cy0, rows, rec_h), cell_edge(cy1, rows, rec_h));
            let (gw, gh) = (gx1 - gx0, gy1 - gy0);
            let flags = if blur { "bilinear" } else { "neighbor" };
            parts.push(format!(
                "[{cur}]split[{next}a][{next}b];[{next}b]crop={gw}:{gh}:{gx0}:{gy0},scale={}:{}:flags=area,scale={gw}:{gh}:flags={flags},crop={rw}:{rh}:{}:{}[{next}c];[{next}a][{next}c]overlay={x0}:{y0}:{enable}[{next}]",
                cx1 - cx0,
                cy1 - cy0,
                x0 - gx0,
                y0 - gy0,
            ));
        }
        cur = next;
    }
    parts.push(format!("[{cur}]null[{out}]"));
    parts.join(";")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{AnnotationItem, VideoAnnotation};

    pub(crate) fn annotation(
        id: &str,
        rect: [f64; 4],
        style: &str,
        span: (u64, u64),
    ) -> VideoAnnotation {
        VideoAnnotation {
            mark: AnnotationItem {
                id: id.into(),
                kind: "blur".into(),
                x1: rect[0],
                y1: rect[1],
                x2: rect[2],
                y2: rect[3],
                color: "#000000".into(),
                stroke_width: 0.0,
                text: None,
                step_number: None,
                points: None,
                redact_style: Some(style.into()),
                font: None,
                pill: None,
            },
            start_ms: span.0,
            end_ms: span.1,
            anchor: "screen".into(),
            monitor: None,
        }
    }

    fn project(fps: u32, annotations: Vec<VideoAnnotation>) -> VideoProject {
        let mut raw = serde_json::json!({
            "id": "p", "title": "p", "created_at": "", "video_path": "", "telemetry_path": null,
            "width": 1920, "height": 1080, "fps": fps, "duration_ms": 10_000,
            "backdrop": {"kind": "gradient", "preset_id": "x", "color_a": "#000000",
                "color_b": "#000000", "color_c": "#000000", "angle": 0},
            "frame": {"padding": 0.0, "radius": 0.0, "shadow": 0.0, "inset": 0.0,
                "aspect": "auto", "browser_bar": false},
            "trim": {"start_ms": 0, "end_ms": 10_000, "cuts": [], "speed": 1.0},
            "zooms": [], "smooth_cursor": false, "click_ripples": false,
            "show_keystrokes": false, "cursor_scale": 1.0
        });
        raw["annotations"] = serde_json::to_value(annotations).unwrap_or_default();
        serde_json::from_value(raw).unwrap()
    }

    /// `tests/fixtures/redaction-golden.json`: what this module makes of a few takes, which
    /// `tests/redactions.test.ts` holds the studio to.
    #[test]
    fn the_studio_draws_the_same_redactions() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/fixtures/redaction-golden.json"
        );
        let mut with_monitor = annotation("m", [0.5, 0.5, 0.7, 0.6], "blur", (2000, 2500));
        with_monitor.monitor = Some("DP-3".into());
        let mut legacy = annotation("legacy", [0.05, 0.05, 0.1, 0.1], "x", (10, 20));
        legacy.mark.redact_style = None;
        legacy.mark.text = Some("solid".into());
        let marks = vec![
            annotation("s", [0.4, 0.4, 0.1, 0.2], "solid", (0, 1000)),
            annotation("p", [0.31, 0.3, 0.52, 0.5], "pixelate", (1041, 2083)),
            annotation("flat", [0.2, 0.2, 0.2, 0.6], "blur", (0, 1000)),
            with_monitor,
            legacy,
        ];
        let round = |v: f64| (v * 1e6).round() / 1e6;
        let mut cases = Vec::new();
        for fps in [24u32, 30, 60] {
            let list: Vec<_> = redactions_of(&project(fps, marks.clone()))
                .into_iter()
                .map(|r| {
                    serde_json::json!({"id": r.id, "rect": r.rect, "style": format!("{:?}", r.style).to_lowercase(),
                        "fromMs": round(r.from_ms), "toMs": round(r.to_ms), "monitor": r.monitor})
                })
                .collect();
            cases.push(serde_json::json!({"fps": fps, "redactions": list}));
        }
        let mut sizes = Vec::new();
        for (w, h) in [(1920u32, 1080u32), (2560, 1600), (1366, 768), (800, 600)] {
            let r = &redactions_of(&project(30, vec![marks[1].clone()]))[0];
            let [x0, y0, x1, y1] = r.pixels(w, h);
            let (pc, pr) = grid(RedactStyle::Pixelate, w, h);
            let (bc, br) = grid(RedactStyle::Blur, w, h);
            sizes.push(serde_json::json!({
                "size": [w, h], "pixels": [x0, y0, x1, y1],
                "pixelate": [pc, pr], "blur": [bc, br],
                "cellsX": cells_over(x0, x1, pc, w, 0), "cellsXBlur": cells_over(x0, x1, bc, w, 1),
                "edges": (0..=pc).step_by(7).map(|k| cell_edge(k, pc, w)).collect::<Vec<_>>(),
            }));
        }
        let got = serde_json::json!({
            "note": "Written by reaper-core's redact tests (REAPER_UPDATE_FIXTURES=1); the studio must agree.",
            "marks": marks, "cases": cases, "sizes": sizes,
        });
        if std::env::var("REAPER_UPDATE_FIXTURES").as_deref() == Ok("1") {
            std::fs::write(
                path,
                format!("{}\n", serde_json::to_string_pretty(&got).unwrap()),
            )
            .unwrap();
        }
        let want: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!(
            got, want,
            "run with REAPER_UPDATE_FIXTURES=1 after a deliberate change"
        );
    }

    #[test]
    fn the_grid_is_the_screenshot_editors() {
        let raw: serde_json::Value =
            serde_json::from_str(include_str!("../../../tests/fixtures/mark-agreement.json"))
                .unwrap();
        for case in raw["cases"].as_array().unwrap() {
            let (w, h) = (
                case["size"][0].as_u64().unwrap() as u32,
                case["size"][1].as_u64().unwrap() as u32,
            );
            for (style, key) in [
                (RedactStyle::Pixelate, "pixelate"),
                (RedactStyle::Blur, "blurCoarse"),
            ] {
                let want = &case["redactCells"][key];
                let (c, r) = grid(style, w, h);
                assert_eq!(
                    (u64::from(c), u64::from(r)),
                    (want[0].as_u64().unwrap(), want[1].as_u64().unwrap()),
                    "{key} at {w}x{h}"
                );
            }
        }
    }

    #[test]
    fn every_frame_a_redaction_overlaps_is_covered_at_24_30_and_60_fps() {
        for fps in [24u32, 30, 60] {
            let frame = 1000.0 / f64::from(fps);
            for (s, e) in [
                (0u64, 1u64),
                (1000, 1001),
                (1041, 2083),
                (999, 1000),
                (17, 34),
            ] {
                let p = project(
                    fps,
                    vec![annotation("r", [0.1, 0.1, 0.2, 0.2], "solid", (s, e))],
                );
                let r = &redactions_of(&p)[0];
                for k in 0..(3 * fps as u64) {
                    let (fs, fe) = (k as f64 * frame, (k + 1) as f64 * frame);
                    let overlaps = fs < e as f64 && fe > s as f64;
                    if overlaps {
                        for t in [fs, fs + frame * 0.5, fe - 1e-6] {
                            assert!(r.active_at(t), "{fps} fps, span {s}–{e}, frame {k} at {t}");
                        }
                    }
                }
                assert!(
                    !r.active_at(e as f64 + 2.0 * frame + 1.0),
                    "ends at {fps} fps"
                );
            }
        }
    }

    #[test]
    fn degenerate_marks_and_other_kinds_are_left_out_and_solid_goes_last() {
        let mut arrow = annotation("arrow", [0.1, 0.1, 0.5, 0.5], "solid", (0, 1000));
        arrow.mark.kind = "arrow".into();
        let p = project(
            30,
            vec![
                annotation("solid", [0.4, 0.4, 0.1, 0.1], "solid", (0, 1000)),
                annotation("flat", [0.2, 0.2, 0.2, 0.6], "blur", (0, 1000)),
                annotation("empty", [0.1, 0.1, 0.2, 0.2], "blur", (500, 500)),
                arrow,
                annotation("blur", [-1.0, 0.5, 2.0, 0.6], "blur", (0, 1000)),
            ],
        );
        let got = redactions_of(&p);
        let ids: Vec<_> = got.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["blur", "solid"]);
        assert_eq!(got[0].rect, [0.0, 0.5, 1.0, 0.6]);
        assert_eq!(got[1].rect, [0.1, 0.1, 0.4, 0.4]);
    }

    /// A frame whose box holds colours found nowhere else; a redaction must leave none of them.
    pub(crate) fn secret_frame(w: u32, h: u32, rect: [u32; 4]) -> Vec<u8> {
        let mut px = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let i = ((y * w + x) * 4) as usize;
                let inside = x >= rect[0] && x < rect[2] && y >= rect[1] && y < rect[3];
                let c = if inside {
                    if (x / 2 + y / 3) % 2 == 0 {
                        [255, 0, 255]
                    } else {
                        [0, 255, 0]
                    }
                } else {
                    [40 + (x % 7) as u8 * 10, 90, 130 + (y % 5) as u8 * 10]
                };
                px[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
            }
        }
        px
    }

    pub(crate) fn hidden_colour(p: &[u8]) -> bool {
        let near = |c: [u8; 3]| {
            p[0].abs_diff(c[0]) <= 40 && p[1].abs_diff(c[1]) <= 40 && p[2].abs_diff(c[2]) <= 40
        };
        near([255, 0, 255]) || near([0, 255, 0])
    }

    #[test]
    fn no_hidden_colour_survives_any_style_at_any_decode_size() {
        for style in ["pixelate", "blur", "solid"] {
            for (w, h) in [(1920u32, 1080u32), (960, 540), (1283, 721)] {
                let p = project(
                    30,
                    vec![annotation("r", [0.3, 0.3, 0.55, 0.5], style, (0, 1000))],
                );
                let r = redactions_of(&p);
                let rect = r[0].pixels(w, h);
                let mut px = secret_frame(w, h, rect);
                let before = px.clone();
                redact_frame(&mut px, w, h, PixelLayout::Rgba8, 1920, 1080, &[&r[0]]);
                let leaks = px.chunks(4).filter(|p| hidden_colour(p)).count();
                assert_eq!(leaks, 0, "{style} at {w}x{h}");
                let changed_outside = (0..h)
                    .flat_map(|y| (0..w).map(move |x| (x, y)))
                    .filter(|&(x, y)| !(x >= rect[0] && x < rect[2] && y >= rect[1] && y < rect[3]))
                    .any(|(x, y)| {
                        let i = ((y * w + x) * 4) as usize;
                        px[i..i + 4] != before[i..i + 4]
                    });
                assert!(
                    !changed_outside,
                    "{style} at {w}x{h} touched pixels outside its box"
                );
            }
        }
    }

    #[test]
    fn pixelate_blocks_sit_on_the_pictures_grid_and_ten_bit_frames_redact_too() {
        let p = project(
            30,
            vec![annotation(
                "r",
                [0.31, 0.3, 0.52, 0.5],
                "pixelate",
                (0, 1000),
            )],
        );
        let r = &redactions_of(&p)[0];
        let (w, h) = (1920u32, 1080u32);
        let (cols, _) = grid(RedactStyle::Pixelate, w, h);
        let rect = r.pixels(w, h);
        let mut px = secret_frame(w, h, rect);
        redact_frame(&mut px, w, h, PixelLayout::Rgba8, w, h, &[r]);
        let y = rect[1] + 2;
        let at = |x: u32| px[((y * w + x) * 4) as usize..][..3].to_vec();
        for x in rect[0]..rect[2] - 1 {
            if cell_of(x, cols, w) == cell_of(x + 1, cols, w) {
                assert_eq!(at(x), at(x + 1), "one block per cell at x {x}");
            }
        }

        let mut ten: Vec<u8> = secret_frame(w, h, rect)
            .chunks(4)
            .flat_map(|p| {
                let c = |v: u8| u32::from(v) * 1023 / 255;
                (c(p[0]) | (c(p[1]) << 10) | (c(p[2]) << 20) | (3 << 30)).to_le_bytes()
            })
            .collect();
        redact_frame(&mut ten, w, h, PixelLayout::Rgb10a2, w, h, &[r]);
        let leaks = ten
            .chunks(4)
            .filter(|p| {
                let v = u32::from_le_bytes([p[0], p[1], p[2], p[3]]);
                let c = |s: u32| (((v >> s) & 0x3ff) * 255 / 1023) as u8;
                hidden_colour(&[c(0), c(10), c(20)])
            })
            .count();
        assert_eq!(leaks, 0);
    }

    #[test]
    fn the_fallback_chain_hides_the_box_through_ffmpeg() {
        let (w, h) = (640u32, 360u32);
        let dir = std::env::temp_dir().join(crate::project::new_id("reaper-redact-ff"));
        std::fs::create_dir_all(&dir).unwrap();
        let p = {
            let mut p = project(
                30,
                vec![
                    annotation("a", [0.2, 0.25, 0.45, 0.5], "pixelate", (0, 400)),
                    annotation("b", [0.55, 0.3, 0.8, 0.55], "blur", (0, 400)),
                    annotation("c", [0.1, 0.7, 0.3, 0.9], "solid", (0, 400)),
                ],
            );
            p.width = w;
            p.height = h;
            p
        };
        let list = redactions_of(&p);
        let mut src = Vec::new();
        for _ in 0..12 {
            let mut f = secret_frame(w, h, list[0].pixels(w, h));
            let b = secret_frame(w, h, list[1].pixels(w, h));
            let c = secret_frame(w, h, list[2].pixels(w, h));
            for i in (0..f.len()).step_by(4) {
                for other in [&b, &c] {
                    if hidden_colour(&other[i..i + 4]) {
                        f[i..i + 4].copy_from_slice(&other[i..i + 4]);
                    }
                }
            }
            src.extend(f);
        }
        let raw_in = dir.join("in.rgba");
        std::fs::write(&raw_in, &src).unwrap();
        let graph = ffmpeg_chain(&list, w, h, 0.0, "0:v", "red");
        let out = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s"])
            .arg(format!("{w}x{h}"))
            .args(["-r", "30", "-i"])
            .arg(&raw_in)
            .args([
                "-filter_complex",
                &graph,
                "-map",
                "[red]",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "pipe:1",
            ])
            .output()
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert_eq!(out.stdout.len(), src.len());
        let leaks = out.stdout.chunks(4).filter(|p| hidden_colour(p)).count();
        assert_eq!(leaks, 0, "{graph}");
    }
}
