//! The compositor's cursor and click ripple (`compositor.wgsl`), drawn on the CPU into a
//! gray + alpha layer the ffmpeg fallback lays over the screen.

use crate::render_plan::CursorPose;

/// How a layer pixel changes what is under it: `under * keep + ink`.
#[derive(Debug, Clone, Copy)]
struct Ink {
    keep: f64,
    ink: f64,
}

impl Ink {
    const CLEAR: Self = Self {
        keep: 1.0,
        ink: 0.0,
    };

    fn mix(&mut self, color: f64, amount: f64) {
        let a = amount.clamp(0.0, 1.0);
        self.ink = self.ink * (1.0 - a) + color * a;
        self.keep *= 1.0 - a;
    }

    fn then(self, next: Self) -> Self {
        Self {
            keep: self.keep * next.keep,
            ink: self.ink * next.keep + next.ink,
        }
    }
}

type V2 = [f64; 2];

fn sub(a: V2, b: V2) -> V2 {
    [a[0] - b[0], a[1] - b[1]]
}

fn dot(a: V2, b: V2) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

fn length(a: V2) -> f64 {
    dot(a, a).sqrt()
}

fn sd_rounded_box(p: V2, half: V2, r: f64) -> f64 {
    let q = [p[0].abs() - half[0] + r, p[1].abs() - half[1] + r];
    length([q[0].max(0.0), q[1].max(0.0)]) + q[0].max(q[1]).min(0.0) - r
}

fn sd_segment(p: V2, a: V2, b: V2) -> f64 {
    let pa = sub(p, a);
    let ba = sub(b, a);
    let h = (dot(pa, ba) / dot(ba, ba).max(1e-6)).clamp(0.0, 1.0);
    length([pa[0] - ba[0] * h, pa[1] - ba[1] * h])
}

fn blurred_edge(d: f64, sigma: f64) -> f64 {
    1.0 / (1.0 + (1.702 * d / sigma.max(1e-3)).exp())
}

const ARROW: [V2; 7] = [
    [0.0, 0.0],
    [0.0, 20.0],
    [5.2, 15.2],
    [8.8, 23.0],
    [12.2, 21.5],
    [8.6, 13.8],
    [15.2, 13.8],
];

fn sd_arrow(p: V2) -> f64 {
    let mut d = dot(sub(p, ARROW[0]), sub(p, ARROW[0]));
    let mut s = 1.0;
    let mut vj = ARROW[6];
    for vi in ARROW {
        let e = sub(vj, vi);
        let w = sub(p, vi);
        let t = (dot(w, e) / dot(e, e).max(1e-6)).clamp(0.0, 1.0);
        let b = [w[0] - e[0] * t, w[1] - e[1] * t];
        d = d.min(dot(b, b));
        let c = [p[1] >= vi[1], p[1] < vj[1], e[0] * w[1] > e[1] * w[0]];
        if c.iter().all(|&x| x) || c.iter().all(|&x| !x) {
            s = -s;
        }
        vj = vi;
    }
    s * d.sqrt()
}

fn sd_pointer(p: V2) -> f64 {
    let index = sd_segment(p, [0.0, 2.2], [0.0, 12.0]) - 2.1;
    let middle = sd_segment(p, [4.2, 8.2], [4.2, 13.0]) - 1.9;
    let ring = sd_segment(p, [8.0, 9.2], [8.0, 13.5]) - 1.8;
    let pinky = sd_segment(p, [11.4, 10.6], [11.4, 14.5]) - 1.6;
    let thumb = sd_segment(p, [-4.5, 11.5], [-1.0, 16.0]) - 2.0;
    let palm = sd_rounded_box(sub(p, [4.4, 16.2]), [7.2, 5.4], 3.6);
    index.min(middle).min(ring.min(pinky)).min(thumb.min(palm))
}

fn sd_ibeam(p: V2) -> f64 {
    let stem = sd_segment(p, [0.0, -9.5], [0.0, 9.5]) - 1.05;
    let top = sd_segment(p, [-4.2, -9.5], [4.2, -9.5]) - 0.95;
    let bottom = sd_segment(p, [-4.2, 9.5], [4.2, 9.5]) - 0.95;
    stem.min(top.min(bottom))
}

fn sd_shape(p: V2, shape: u8) -> f64 {
    match shape {
        2 => sd_ibeam(p),
        1 => sd_pointer(p),
        _ => sd_arrow(p),
    }
}

/// Interleaved gradient noise, as the compositor dithers its motion-blur taps.
fn ign(px: V2, frame: f64) -> f64 {
    let p = [px[0] + frame * 5.588238, px[1] + frame * 5.588238];
    (52.9829189 * dot(p, [0.06711056, 0.00583715]).fract()).fract()
}

/// The compositor's dot fill `(0.08, 0.08, 0.10)` as one gray: the layer is gray + alpha.
const DOT_FILL: f64 = 0.08 * 0.2126 + 0.08 * 0.7152 + 0.10 * 0.0722;

fn single_cursor(px: V2, tip: V2, size: f64, opacity: f64, shape: u8) -> Ink {
    let mut ink = Ink::CLEAR;
    if shape == 3 {
        let dist = length(sub(px, tip));
        let r = 9.0 * size;
        ink.mix(DOT_FILL, (r - dist + 0.5).clamp(0.0, 1.0) * 0.42 * opacity);
        let ring = (1.35 * size - (dist - r).abs() + 0.5).clamp(0.0, 1.0);
        ink.mix(1.0, ring * 0.92 * opacity);
        ink.mix(1.0, (2.6 * size - dist + 0.5).clamp(0.0, 1.0) * opacity);
        return ink;
    }
    let local = |offset_y: f64| {
        let q = sub(px, [tip[0], tip[1] + offset_y]);
        sd_shape([q[0] / size, q[1] / size], shape) * size
    };
    ink.mix(
        0.0,
        blurred_edge(local(1.5 * size), 3.0 * size) * 0.35 * opacity,
    );
    let d = local(0.0);
    ink.mix(10.0 / 255.0, (0.5 - d).clamp(0.0, 1.0) * opacity);
    ink.mix(
        1.0,
        (0.5 - (d.abs() - 0.8 * size)).clamp(0.0, 1.0) * opacity,
    );
    ink
}

fn ripple(px: V2, pose: &CursorPose, progress: f64) -> Ink {
    let mut ink = Ink::CLEAR;
    let eased = 1.0 - (1.0 - progress).powi(3);
    let ring_r = (8.0 + eased * 26.0) * pose.unit * pose.cursor_scale;
    let dist = length(sub(px, pose.tip));
    let fade = 1.0 - progress;
    ink.mix(1.0, (ring_r - dist + 0.5).clamp(0.0, 1.0) * fade * 0.14);
    ink.mix(
        1.0,
        (pose.unit - (dist - ring_r).abs() + 0.5).clamp(0.0, 1.0) * fade * 0.85,
    );
    ink
}

/// A frame-sized gray + alpha (`ya8`) layer holding only the cursor.
pub struct CursorLayer {
    pub width: u32,
    pub height: u32,
    /// Where the frame sits in the output, for the compositor's noise pattern.
    origin: V2,
    pub pixels: Vec<u8>,
    dirty: Option<[usize; 4]>,
}

impl CursorLayer {
    pub fn new(width: u32, height: u32, origin: [f64; 2]) -> Self {
        Self {
            width,
            height,
            origin,
            pixels: vec![0; width as usize * height as usize * 2],
            dirty: None,
        }
    }

    fn clear(&mut self) {
        if let Some([x0, y0, x1, y1]) = self.dirty.take() {
            let w = self.width as usize;
            for y in y0..y1 {
                self.pixels[(y * w + x0) * 2..(y * w + x1) * 2].fill(0);
            }
        }
    }

    /// Draws frame `frame_index`'s cursor, clearing the last one.
    pub fn paint(&mut self, pose: Option<&CursorPose>, frame_index: u64) {
        self.clear();
        let Some(pose) = pose else { return };
        let size = pose.size();
        let show_cursor = pose.draw && pose.opacity > 0.01 && size > 0.01;
        let ripple_at = pose.ripple.filter(|p| (0.0..=1.0).contains(p));
        if !show_cursor && ripple_at.is_none() {
            return;
        }
        let mut reach: f64 = 0.0;
        if show_cursor {
            let streak = length(pose.vel).min(42.0) * 0.45;
            reach = reach.max(48.0 * size + streak);
        }
        if ripple_at.is_some() {
            reach = reach.max((34.0 * pose.cursor_scale + 2.0) * pose.unit + 2.0);
        }
        let (w, h) = (self.width as usize, self.height as usize);
        let span = |c: f64, n: usize| {
            let lo = (c - reach).floor().max(0.0) as usize;
            let hi = ((c + reach).ceil().max(0.0) as usize).min(n);
            (lo.min(n), hi)
        };
        let (x0, x1) = span(pose.tip[0], w);
        let (y0, y1) = span(pose.tip[1], h);
        if x0 >= x1 || y0 >= y1 {
            return;
        }
        self.dirty = Some([x0, y0, x1, y1]);
        let frame = frame_index as f64;
        for y in y0..y1 {
            for x in x0..x1 {
                let px = [x as f64 + 0.5, y as f64 + 0.5];
                let mut ink = ripple_at.map_or(Ink::CLEAR, |p| ripple(px, pose, p));
                if show_cursor {
                    let out_px = [px[0] + self.origin[0], px[1] + self.origin[1]];
                    ink = ink.then(cursor_at(px, out_px, pose, size, frame));
                }
                let alpha = 1.0 - ink.keep;
                let i = (y * w + x) * 2;
                if alpha > 0.5 / 255.0 {
                    self.pixels[i] = (ink.ink / alpha * 255.0).round().clamp(0.0, 255.0) as u8;
                    self.pixels[i + 1] = (alpha * 255.0).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
    }
}

/// The cursor with the compositor's motion blur: five dithered taps along its motion.
fn cursor_at(px: V2, noise_px: V2, pose: &CursorPose, size: f64, frame: f64) -> Ink {
    let speed = length(pose.vel);
    if speed < 6.0 {
        return single_cursor(px, pose.tip, size, pose.opacity, pose.shape);
    }
    let k = (42.0 / speed).min(1.0);
    let jitter = ign(noise_px, frame);
    let mut sum = Ink {
        keep: 0.0,
        ink: 0.0,
    };
    for i in 0..5 {
        let t = ((f64::from(i) + jitter) / 5.0) * 0.45;
        let tip = [
            pose.tip[0] - pose.vel[0] * k * t,
            pose.tip[1] - pose.vel[1] * k * t,
        ];
        let one = single_cursor(px, tip, size, pose.opacity, pose.shape);
        sum.keep += one.keep / 5.0;
        sum.ink += one.ink / 5.0;
    }
    sum
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pose() -> CursorPose {
        CursorPose {
            tip: [40.0, 30.0],
            vel: [0.0, 0.0],
            unit: 1.0,
            cursor_scale: 1.0,
            click_scale: 1.0,
            opacity: 1.0,
            shape: 0,
            draw: true,
            ripple: None,
        }
    }

    fn at(layer: &CursorLayer, x: usize, y: usize) -> (u8, u8) {
        let i = (y * layer.width as usize + x) * 2;
        (layer.pixels[i], layer.pixels[i + 1])
    }

    #[test]
    fn arrow_is_dark_inside_white_outlined_and_clear_far_away() {
        let mut layer = CursorLayer::new(120, 90, [0.0, 0.0]);
        layer.paint(Some(&pose()), 0);
        let (gray, alpha) = at(&layer, 43, 45);
        assert!(alpha > 250 && gray < 40, "inside the arrow: {gray}/{alpha}");
        let (gray, alpha) = at(&layer, 40, 30);
        assert!(
            alpha > 200 && gray > 200,
            "the tip's outline: {gray}/{alpha}"
        );
        assert_eq!(at(&layer, 110, 5), (0, 0));
    }

    #[test]
    fn a_new_frame_clears_the_last_cursor() {
        let mut layer = CursorLayer::new(160, 90, [0.0, 0.0]);
        layer.paint(Some(&pose()), 0);
        let moved = CursorPose {
            tip: [120.0, 30.0],
            ..pose()
        };
        layer.paint(Some(&moved), 1);
        assert_eq!(at(&layer, 43, 45), (0, 0));
        assert!(at(&layer, 123, 45).1 > 250);
        layer.paint(None, 2);
        assert!(layer.pixels.iter().all(|&v| v == 0));
    }

    #[test]
    fn a_baked_in_pointer_still_gets_its_click_ripple() {
        let mut layer = CursorLayer::new(120, 90, [0.0, 0.0]);
        let click = CursorPose {
            draw: false,
            ripple: Some(0.2),
            ..pose()
        };
        layer.paint(Some(&click), 0);
        let eased = 1.0 - 0.8f64.powi(3);
        let ring = (8.0 + eased * 26.0).round() as usize;
        assert!(at(&layer, 40 + ring, 30).1 > 100);
        assert_eq!(at(&layer, 43, 45).0, 255, "no dark arrow fill");
    }
}
