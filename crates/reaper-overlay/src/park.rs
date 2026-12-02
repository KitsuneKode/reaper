//! Keeps the pill out of its own recordings: where it should sit while a monitor, window or
//! region is being captured, in Hyprland's global layout coordinates.

/// A rectangle in layout pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    pub fn new((x, y, w, h): (i32, i32, i32, i32)) -> Self {
        Self { x, y, w, h }
    }

    fn right(self) -> i32 {
        self.x + self.w
    }

    fn bottom(self) -> i32 {
        self.y + self.h
    }

    pub fn intersects(self, o: Self) -> bool {
        self.x < o.right() && o.x < self.right() && self.y < o.bottom() && o.y < self.bottom()
    }

    pub fn contains(self, o: Self) -> bool {
        o.x >= self.x && o.y >= self.y && o.right() <= self.right() && o.bottom() <= self.bottom()
    }

    fn centre(self) -> (i32, i32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }

    fn contains_point(self, (x, y): (i32, i32)) -> bool {
        x >= self.x && x < self.right() && y >= self.y && y < self.bottom()
    }
}

/// Where the pill goes for the length of a recording.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Park {
    /// Already out of frame.
    Stay,
    /// Same monitor, moved to a monitor-relative `(left, bottom)` margin pair.
    Move { left: i32, bottom: i32 },
    /// Onto another, unrecorded monitor (bottom centre).
    Monitor(String),
    /// Nowhere is out of frame: hidden until the recording stops.
    Hide,
}

const GAP: i32 = 12;
const EDGE: i32 = 8;

/// Plans the pill's place. `capture` is the recorded area (a whole monitor for a screen
/// recording), `pill` the pill's current rect and `monitors` every output by connector.
pub fn plan(capture: Rect, pill: Rect, monitors: &[(String, Rect)]) -> Park {
    if !pill.intersects(capture) {
        return Park::Stay;
    }
    let pill_monitor = monitors
        .iter()
        .find(|(_, m)| m.contains_point(pill.centre()))
        .map(|(_, m)| *m);
    if let Some(mon) = pill_monitor {
        if let Some(spot) = outside(capture, pill, mon) {
            return Park::Move {
                left: spot.x - mon.x,
                bottom: mon.bottom() - spot.bottom(),
            };
        }
    }
    monitors
        .iter()
        .filter(|(_, m)| !m.intersects(capture))
        .max_by_key(|(_, m)| i64::from(m.w) * i64::from(m.h))
        .map_or(Park::Hide, |(name, _)| Park::Monitor(name.clone()))
}

/// The nearest spot on `mon` for a `pill`-sized rect that keeps clear of `capture`:
/// below it, above it, then to its right or left, keeping the pill's column where possible.
fn outside(capture: Rect, pill: Rect, mon: Rect) -> Option<Rect> {
    let clamp_x = |x: i32| {
        x.clamp(
            mon.x + EDGE,
            (mon.right() - pill.w - EDGE).max(mon.x + EDGE),
        )
    };
    let clamp_y = |y: i32| {
        y.clamp(
            mon.y + EDGE,
            (mon.bottom() - pill.h - EDGE).max(mon.y + EDGE),
        )
    };
    let candidates = [
        Rect {
            x: clamp_x(pill.x),
            y: capture.bottom() + GAP,
            ..pill
        },
        Rect {
            x: clamp_x(pill.x),
            y: mon.bottom() - pill.h - EDGE,
            ..pill
        },
        Rect {
            x: clamp_x(pill.x),
            y: capture.y - GAP - pill.h,
            ..pill
        },
        Rect {
            x: capture.right() + GAP,
            y: clamp_y(pill.y),
            ..pill
        },
        Rect {
            x: capture.x - GAP - pill.w,
            y: clamp_y(pill.y),
            ..pill
        },
    ];
    candidates
        .into_iter()
        .find(|c| mon.contains(*c) && !c.intersects(capture))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(x: i32, y: i32, w: i32, h: i32) -> Rect {
        Rect { x, y, w, h }
    }

    #[test]
    fn a_screen_recording_parks_the_pill_on_the_other_monitor_or_hides_it() {
        let left = ("DP-1".to_owned(), r(0, 0, 2560, 1440));
        let right = ("HDMI-A-1".to_owned(), r(2560, 0, 1920, 1080));
        let pill = r(1000, 1378, 430, 44);
        let both = [left.clone(), right.clone()];
        assert_eq!(plan(left.1, pill, &both), Park::Monitor("HDMI-A-1".into()));
        assert_eq!(
            plan(right.1, pill, &both),
            Park::Stay,
            "pill isn't recorded"
        );
        assert_eq!(plan(left.1, pill, &[left]), Park::Hide, "the only monitor");
    }

    #[test]
    fn a_window_recording_moves_the_pill_clear_of_the_window() {
        let mon = ("DP-1".to_owned(), r(0, 0, 2560, 1440));
        let pill = r(1065, 1378, 430, 44);
        let window = r(400, 300, 1700, 1100);
        let planned = plan(window, pill, std::slice::from_ref(&mon));
        assert!(matches!(planned, Park::Move { .. }), "{planned:?}");
        if let Park::Move { left, bottom } = planned {
            let moved = r(left, 1440 - bottom - 44, 430, 44);
            assert!(!moved.intersects(window), "{moved:?}");
            assert!(mon.1.contains(moved));
        }
        let small = r(800, 200, 600, 400);
        assert_eq!(plan(small, pill, std::slice::from_ref(&mon)), Park::Stay);
        let huge = r(0, 0, 2560, 1430);
        let other = ("HDMI-A-1".to_owned(), r(2560, 0, 1920, 1080));
        assert_eq!(
            plan(huge, pill, &[mon.clone(), other]),
            Park::Monitor("HDMI-A-1".into()),
            "no room left on this monitor: park on the other"
        );
        assert_eq!(plan(huge, pill, &[mon]), Park::Hide);
    }
}
