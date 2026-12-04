use gtk4::prelude::*;
use gtk4::{cairo, gio, glib, DrawingArea, Overlay, Widget};
use serde::{Deserialize, Serialize};
use std::cell::Cell;
use std::f64::consts::{FRAC_PI_2, PI};
use std::path::{Path, PathBuf};
use std::rc::Rc;

use crate::tokens_gen as tokens;

#[cfg(test)]
pub const DARK_ACCENT: Rgba = Rgba::from_token(tokens::DARK.primary);

/// Logical height of the idle and recording pill.
pub const PILL_HEIGHT: f64 = 44.0;
/// Where the nested main capsule begins; everything left of it is the grip ear.
pub const EAR_WIDTH: f64 = 22.0;
/// Corner radius of the active-source highlight square.
pub const SOURCE_RADIUS: f64 = tokens::RADIUS_LG;
/// Inset of every nested control from the main capsule's edge.
#[cfg(test)]
pub const CAPSULE_INSET: f64 = 5.0;
/// Left corners of the main capsule: concentric with the source square it holds.
pub const CAPSULE_LEFT_RADIUS: f64 = tokens::RADIUS_XL;
/// Left corners of the grip ear tucked behind the main capsule.
pub const EAR_LEFT_RADIUS: f64 = tokens::RADIUS_XL;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum GlassTheme {
    Light,
    #[default]
    Dark,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemePref {
    #[default]
    Auto,
    Light,
    Dark,
}

impl ThemePref {
    pub fn label(self) -> &'static str {
        match self {
            Self::Auto => "Auto",
            Self::Light => "Light",
            Self::Dark => "Dark",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rgba {
    pub r: f64,
    pub g: f64,
    pub b: f64,
    pub a: f64,
}

impl Rgba {
    pub const fn new(r: f64, g: f64, b: f64, a: f64) -> Self {
        Self { r, g, b, a }
    }

    pub const fn rgb8(r: u8, g: u8, b: u8, a: f64) -> Self {
        Self {
            r: r as f64 / 255.0,
            g: g as f64 / 255.0,
            b: b as f64 / 255.0,
            a,
        }
    }

    const fn from_token(color: tokens::TokenRgba) -> Self {
        Self::new(color.r, color.g, color.b, color.a)
    }

    pub fn set(self, cr: &cairo::Context) {
        cr.set_source_rgba(self.r, self.g, self.b, self.a);
    }
}

impl From<gtk4::gdk::RGBA> for Rgba {
    fn from(c: gtk4::gdk::RGBA) -> Self {
        Self::new(
            f64::from(c.red()),
            f64::from(c.green()),
            f64::from(c.blue()),
            f64::from(c.alpha()),
        )
    }
}

/// Every colour the Cairo glass needs for one theme.
#[derive(Clone, Copy, Debug)]
pub struct Palette {
    pub base: Rgba,
    pub ear: Rgba,
    pub gloss_top: f64,
    pub lip: f64,
    pub bottom_shade: f64,
    pub rim: Rgba,
    pub rim_key: f64,
    pub rim_bounce: f64,
    pub ring: Rgba,
    pub ear_shadow: f64,
    pub cta_fill: Rgba,
    pub cta_hover: Rgba,
    pub cta_border: Rgba,
    pub cta_lip: f64,
}

impl GlassTheme {
    fn tokens(self) -> &'static tokens::TokenPalette {
        match self {
            Self::Light => &tokens::LIGHT,
            Self::Dark => &tokens::DARK,
        }
    }

    pub fn accent(self) -> Rgba {
        Rgba::from_token(self.tokens().primary)
    }

    #[cfg(test)]
    pub fn accent_hover(self) -> Rgba {
        Rgba::from_token(self.tokens().primary_hover)
    }

    fn accent_fill(self) -> Rgba {
        Rgba::from_token(self.tokens().primary_fill)
    }

    pub fn danger(self) -> Rgba {
        Rgba::from_token(self.tokens().danger)
    }

    pub fn palette(self) -> Palette {
        let shared = self.tokens();
        match self {
            Self::Light => Palette {
                base: Rgba::from_token(shared.glass_bg),
                ear: Rgba::from_token(shared.glass_ear),
                gloss_top: 0.55,
                lip: shared.glass_lip.a,
                bottom_shade: 0.04,
                rim: Rgba::new(1.0, 1.0, 1.0, 1.0),
                rim_key: 0.88,
                rim_bounce: 0.48,
                ring: Rgba::from_token(shared.glass_ring),
                ear_shadow: 0.08,
                cta_fill: Rgba::from_token(shared.glass_cta),
                cta_hover: Rgba::from_token(shared.glass_cta_hover),
                cta_border: Rgba::from_token(shared.glass_border),
                cta_lip: 0.9,
            },
            Self::Dark => Palette {
                base: Rgba::from_token(shared.glass_bg),
                ear: Rgba::from_token(shared.glass_ear),
                gloss_top: 0.40 * 0.48,
                lip: shared.glass_lip.a,
                bottom_shade: 0.14,
                rim: Rgba::new(1.0, 1.0, 1.0, 1.0),
                rim_key: 0.52,
                rim_bounce: 0.24,
                ring: Rgba::from_token(shared.glass_ring),
                ear_shadow: 0.34,
                cta_fill: Rgba::from_token(shared.glass_cta),
                cta_hover: Rgba::from_token(shared.glass_cta_hover),
                cta_border: Rgba::from_token(shared.glass_border),
                cta_lip: 0.28,
            },
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Light => "Light",
            Self::Dark => "Dark",
        }
    }

    pub fn css_class(self) -> &'static str {
        match self {
            Self::Light => "theme-light",
            Self::Dark => "theme-dark",
        }
    }

    pub fn apply_class<W: IsA<Widget>>(self, widget: &W) {
        let other = match self {
            Self::Light => Self::Dark,
            Self::Dark => Self::Light,
        };
        widget.remove_css_class(other.css_class());
        widget.add_css_class(self.css_class());
        if reduce_motion() {
            widget.add_css_class("reduce-motion");
        } else {
            widget.remove_css_class("reduce-motion");
        }
    }
}

thread_local! {
    static HYPR_REDUCE_MOTION: Cell<bool> = const { Cell::new(false) };
}

fn animations_disabled(option: &serde_json::Value) -> bool {
    option
        .get("bool")
        .and_then(serde_json::Value::as_bool)
        .map_or_else(
            || option.get("int").and_then(serde_json::Value::as_i64) == Some(0),
            |enabled| !enabled,
        )
}

pub fn read_motion_setting() {
    let disabled = crate::hypr::option_json("animations:enabled")
        .as_ref()
        .is_some_and(animations_disabled);
    HYPR_REDUCE_MOTION.set(disabled);
}

pub fn reduce_motion() -> bool {
    HYPR_REDUCE_MOTION.get()
        || gtk4::Settings::default().is_some_and(|settings| !settings.is_gtk_enable_animations())
}

static SURFACE_SCALE: cairo::UserDataKey<f64> = cairo::UserDataKey::new();

pub fn set_surface_scale(widget: &impl IsA<Widget>, cr: &cairo::Context) {
    if let Some(surface) = widget.native().and_then(|native| native.surface()) {
        let _ = cr
            .target()
            .set_user_data(&SURFACE_SCALE, Rc::new(surface.scale()));
    }
}

fn physical_pixel(cr: &cairo::Context) -> f64 {
    1.0 / cr
        .target()
        .user_data(&SURFACE_SCALE)
        .map_or(1.0, |scale| (*scale).max(1.0))
}

fn pixel_center(x: f64, pixel: f64) -> f64 {
    ((x / pixel).floor() + 0.5) * pixel
}

/// Reads one theme word from env values, kuwai state or `color-scheme`.
pub fn parse_theme_word(raw: &str) -> Option<GlassTheme> {
    let word = raw.trim().trim_matches(|c| c == '\'' || c == '"').trim();
    match word.to_ascii_lowercase().as_str() {
        "light" | "day" | "prefer-light" | "default" => Some(GlassTheme::Light),
        "dark" | "night" | "prefer-dark" => Some(GlassTheme::Dark),
        _ => None,
    }
}

/// Precedence: `REAPER_THEME` (light|dark), the pill's saved choice, kuwai's look, `color-scheme`, dark.
pub fn resolve_theme(
    env: Option<&str>,
    pref: ThemePref,
    kuwai: Option<&str>,
    color_scheme: Option<&str>,
) -> GlassTheme {
    if let Some(theme) = env.and_then(|e| match e.trim().to_ascii_lowercase().as_str() {
        "light" => Some(GlassTheme::Light),
        "dark" => Some(GlassTheme::Dark),
        _ => None,
    }) {
        return theme;
    }
    match pref {
        ThemePref::Light => return GlassTheme::Light,
        ThemePref::Dark => return GlassTheme::Dark,
        ThemePref::Auto => {}
    }
    kuwai
        .and_then(parse_theme_word)
        .or_else(|| color_scheme.and_then(parse_theme_word))
        .unwrap_or(GlassTheme::Dark)
}

pub fn state_home() -> PathBuf {
    std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| glib::home_dir().join(".local/state"))
}

pub fn reaper_appearance_file() -> PathBuf {
    state_home().join("reaper/appearance.json")
}

pub fn kuwai_look_dir() -> PathBuf {
    state_home().join("kuwai/look")
}

/// kuwai's plain `light` / `dark` word, written whenever the desktop flips mode.
pub fn kuwai_theme_file() -> PathBuf {
    state_home().join("kuwai/theme")
}

fn json_mode(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    let mode = value.get("mode")?.as_str()?;
    parse_theme_word(mode).map(|_| mode.to_owned())
}

/// Adapter-published light/dark mode (`$XDG_STATE_HOME/reaper/appearance.json`),
/// falling back to kuwai's native look files when present.
pub fn adapter_mode(state: &Path) -> Option<String> {
    json_mode(&state.join("reaper/appearance.json")).or_else(|| kuwai_mode(state))
}

/// kuwai's resolved light/dark mode, if this desktop is kuwai.
pub fn kuwai_mode(state: &Path) -> Option<String> {
    if let Ok(text) = std::fs::read_to_string(state.join("kuwai/theme")) {
        if parse_theme_word(&text).is_some() {
            return Some(text.trim().to_owned());
        }
    }
    let look = state.join("kuwai/look");
    json_mode(&look.join("current/palette.json")).or_else(|| json_mode(&look.join("state.json")))
}

/// The desktop `color-scheme` through GSettings, only when the schema is installed.
pub fn color_scheme_settings() -> Option<gio::Settings> {
    let source = gio::SettingsSchemaSource::default()?;
    let schema = source.lookup("org.gnome.desktop.interface", true)?;
    if !schema.has_key("color-scheme") {
        return None;
    }
    Some(gio::Settings::new("org.gnome.desktop.interface"))
}

pub fn detect_theme(pref: ThemePref, settings: Option<&gio::Settings>) -> GlassTheme {
    let env = std::env::var("REAPER_THEME").ok();
    let adapter = adapter_mode(&state_home());
    let scheme = settings.map(|s| s.string("color-scheme").to_string());
    resolve_theme(env.as_deref(), pref, adapter.as_deref(), scheme.as_deref())
}

pub fn rounded_rect(cr: &cairo::Context, x: f64, y: f64, w: f64, h: f64, r: f64) {
    asymmetric_rounded_rect(cr, x, y, w, h, r, r);
}

/// The radii a `w`×`h` rect can hold: each at most half the height, together at most the width.
pub fn fit_radii(w: f64, h: f64, r_left: f64, r_right: f64) -> (f64, f64) {
    let cap = (h * 0.5).max(0.0);
    let (l, r) = (r_left.clamp(0.0, cap), r_right.clamp(0.0, cap));
    let sum = l + r;
    if sum > w.max(0.0) && sum > 0.0 {
        let k = w.max(0.0) / sum;
        (l * k, r * k)
    } else {
        (l, r)
    }
}

/// Hyprland's `rounding_power` for a continuous (G2) Apple-style corner: a superellipse
/// `|x|^4 + |y|^4 = 1` instead of the circle's `|x|^2 + |y|^2 = 1`.
pub const ROUNDING_POWER: f64 = 4.0;
/// How far a continuous corner reaches along each edge, relative to its nominal radius,
/// so the superellipse reads as the same size as the circle it replaces.
pub const CORNER_REACH: f64 = 1.7;
const CORNER_STEPS: usize = 24;

/// The `(reach, power)` of one continuous corner with nominal radius `r` in a box whose
/// shorter half-side is `room`. With space to spare it is a power-4 squircle reaching
/// `1.7 r`; squeezed (a capsule end) it relaxes back towards a true circle so pills stay
/// round.
pub fn corner_shape(r: f64, room: f64) -> (f64, f64) {
    if r <= 0.0 {
        return (0.0, 2.0);
    }
    let reach = (r * CORNER_REACH).min(room.max(r)).max(r);
    let t = ((reach / r - 1.0) / (CORNER_REACH - 1.0)).clamp(0.0, 1.0);
    (reach, 2.0 + (ROUNDING_POWER - 2.0) * t)
}

/// The point at angle `a` on a superellipse of semi-axis `e` and exponent `p` around `(cx, cy)`.
fn superellipse_point(cx: f64, cy: f64, e: f64, p: f64, a: f64) -> (f64, f64) {
    let k = 2.0 / p;
    let (c, s) = (a.cos(), a.sin());
    (
        cx + e * c.signum() * c.abs().powf(k),
        cy + e * s.signum() * s.abs().powf(k),
    )
}

fn corner(cr: &cairo::Context, cx: f64, cy: f64, (e, p): (f64, f64), a0: f64) {
    if e <= 0.0 {
        cr.line_to(cx, cy);
        return;
    }
    for i in 0..=CORNER_STEPS {
        let a = a0 + FRAC_PI_2 * i as f64 / CORNER_STEPS as f64;
        let (x, y) = superellipse_point(cx, cy, e, p, a);
        cr.line_to(x, y);
    }
}

/// The continuous corners a `w`×`h` rect with `(r_left, r_right)` radii actually gets.
fn corner_shapes(w: f64, h: f64, r_left: f64, r_right: f64) -> ((f64, f64), (f64, f64)) {
    let (l, r) = fit_radii(w, h, r_left, r_right);
    let half_h = (h * 0.5).max(0.0);
    let share = |mine: f64| {
        if l + r > 0.0 {
            w.max(0.0) * mine / (l + r)
        } else {
            0.0
        }
    };
    (
        corner_shape(l, half_h.min(share(l))),
        corner_shape(r, half_h.min(share(r))),
    )
}

/// A rect whose two left corners share `r_left` and two right corners share `r_right`,
/// traced with continuous (G2 superellipse) corners.
pub fn asymmetric_rounded_rect(
    cr: &cairo::Context,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    r_left: f64,
    r_right: f64,
) {
    let (lc, rc) = corner_shapes(w, h, r_left, r_right);
    let (le, re) = (lc.0, rc.0);
    cr.new_sub_path();
    corner(cr, x + w - re, y + re, rc, -FRAC_PI_2);
    corner(cr, x + w - re, y + h - re, rc, 0.0);
    corner(cr, x + le, y + h - le, lc, FRAC_PI_2);
    corner(cr, x + le, y + le, lc, PI);
    cr.close_path();
}

/// Whether `(px, py)` lies inside the shape `asymmetric_rounded_rect` traces.
pub fn silhouette_contains(
    (x, y, w, h): (f64, f64, f64, f64),
    r_left: f64,
    r_right: f64,
    (px, py): (f64, f64),
) -> bool {
    if px < x || px > x + w || py < y || py > y + h {
        return false;
    }
    let ((le, lp), (re, rp)) = corner_shapes(w, h, r_left, r_right);
    let inside = |cx: f64, cy: f64, e: f64, p: f64| {
        ((px - cx).abs() / e).powf(p) + ((py - cy).abs() / e).powf(p) <= 1.0 + 1e-9
    };
    if le > 0.0 && px < x + le {
        if py < y + le {
            return inside(x + le, y + le, le, lp);
        }
        if py > y + h - le {
            return inside(x + le, y + h - le, le, lp);
        }
    }
    if re > 0.0 && px > x + w - re {
        if py < y + re {
            return inside(x + w - re, y + re, re, rp);
        }
        if py > y + h - re {
            return inside(x + w - re, y + h - re, re, rp);
        }
    }
    true
}

/// The silhouette as whole-pixel horizontal bands `(x, y, w, h)`, merged where rows agree:
/// an input region that lets clicks on the transparent corners fall through.
pub fn silhouette_bands(
    rect: (f64, f64, f64, f64),
    r_left: f64,
    r_right: f64,
) -> Vec<(i32, i32, i32, i32)> {
    let (x, y, w, h) = rect;
    let mut bands: Vec<(i32, i32, i32, i32)> = Vec::new();
    let top = y.floor() as i32;
    let bottom = (y + h).ceil() as i32;
    for row in top..bottom {
        let cy = f64::from(row) + 0.5;
        let mut left = None;
        let mut right = None;
        let x0 = x.floor() as i32;
        let x1 = (x + w).ceil() as i32;
        for col in x0..x1 {
            if silhouette_contains(rect, r_left, r_right, (f64::from(col) + 0.5, cy)) {
                left = Some(col);
                break;
            }
        }
        for col in (x0..x1).rev() {
            if silhouette_contains(rect, r_left, r_right, (f64::from(col) + 0.5, cy)) {
                right = Some(col + 1);
                break;
            }
        }
        let (Some(l), Some(r)) = (left, right) else {
            continue;
        };
        match bands.last_mut() {
            Some(b) if b.0 == l && b.0 + b.2 == r && b.1 + b.3 == row => b.3 += 1,
            _ => bands.push((l, row, r - l, 1)),
        }
    }
    bands
}

fn clear(cr: &cairo::Context) -> Result<(), cairo::Error> {
    cr.save()?;
    cr.set_operator(cairo::Operator::Clear);
    cr.paint()?;
    cr.restore()
}

fn sheen(cr: &cairo::Context, p: &Palette, y: f64, h: f64) -> Result<(), cairo::Error> {
    let g = cairo::LinearGradient::new(0.0, y, 0.0, y + h);
    g.add_color_stop_rgba(0.0, 1.0, 1.0, 1.0, p.gloss_top);
    g.add_color_stop_rgba(0.40, 1.0, 1.0, 1.0, 0.0);
    g.add_color_stop_rgba(0.70, 0.0, 0.0, 0.0, 0.0);
    g.add_color_stop_rgba(1.0, 0.0, 0.0, 0.0, p.bottom_shade);
    cr.set_source(&g)?;
    cr.paint()?;
    let lip_px = 3.0 / h.max(3.0);
    let lip = cairo::LinearGradient::new(0.0, y, 0.0, y + h);
    lip.add_color_stop_rgba(0.0, 1.0, 1.0, 1.0, p.lip * 0.55);
    lip.add_color_stop_rgba(lip_px, 1.0, 1.0, 1.0, 0.0);
    cr.set_source(&lip)?;
    cr.paint()
}

/// Directional rim: bright key light from the top-left, a softer bounce bottom-right.
fn rim(
    cr: &cairo::Context,
    p: &Palette,
    (x, y, w, h): (f64, f64, f64, f64),
    (rl, rr): (f64, f64),
    strength: f64,
) -> Result<(), cairo::Error> {
    let pixel = physical_pixel(cr);
    let left = pixel_center(x + 1.45, pixel);
    let top = pixel_center(y + 1.45, pixel);
    let right = pixel_center(x + w - 1.45, pixel);
    let bottom = pixel_center(y + h - 1.45, pixel);
    asymmetric_rounded_rect(
        cr,
        left,
        top,
        right - left,
        bottom - top,
        (rl - 1.45).max(0.5),
        (rr - 1.45).max(0.5),
    );
    let g = cairo::LinearGradient::new(x, y, x + w * 0.55, y + h * 1.6);
    let c = p.rim;
    g.add_color_stop_rgba(0.0, c.r, c.g, c.b, p.rim_key * strength);
    g.add_color_stop_rgba(0.35, c.r, c.g, c.b, p.rim_key * 0.30 * strength);
    g.add_color_stop_rgba(0.70, c.r, c.g, c.b, p.rim_bounce * 0.35 * strength);
    g.add_color_stop_rgba(1.0, c.r, c.g, c.b, p.rim_bounce * strength);
    cr.set_source(&g)?;
    cr.set_line_width(pixel);
    cr.stroke()
}

fn ring(
    cr: &cairo::Context,
    p: &Palette,
    (x, y, w, h): (f64, f64, f64, f64),
    (rl, rr): (f64, f64),
) {
    let pixel = physical_pixel(cr);
    let left = pixel_center(x, pixel);
    let top = pixel_center(y, pixel);
    let right = pixel_center(x + w, pixel);
    let bottom = pixel_center(y + h, pixel);
    asymmetric_rounded_rect(cr, left, top, right - left, bottom - top, rl, rr);
    p.ring.set(cr);
    cr.set_line_width(pixel);
    let _ = cr.stroke();
}

/// Liquid Glass panel (`glasscard.frag` in Cairo) with alpha 0 outside the rounded silhouette.
pub fn draw_glass_panel(
    cr: &cairo::Context,
    width: f64,
    height: f64,
    radius: f64,
    theme: GlassTheme,
) -> Result<(), cairo::Error> {
    clear(cr)?;
    if width < 4.0 || height < 4.0 {
        return Ok(());
    }
    let p = theme.palette();
    let (x, y, w, h) = (0.5, 0.5, width - 1.0, height - 1.0);
    let r = radius.min(h * 0.5);
    cr.save()?;
    rounded_rect(cr, x, y, w, h, r);
    cr.clip();
    p.base.set(cr);
    cr.paint()?;
    sheen(cr, &p, y, h.min(140.0))?;
    rim(cr, &p, (x, y, w, h), (r, r), 1.0)?;
    cr.restore()?;
    ring(cr, &p, (x, y, w, h), (r, r));
    Ok(())
}

/// A rect `(x, y, w, h)` and its `(r_left, r_right)` corner radii.
pub type Outline = ((f64, f64, f64, f64), (f64, f64));

/// The outer silhouette and the nested main capsule of a pill `width` wide, as
/// `((x, y, w, h), (r_left, r_right))` each. Kept in one place so the drawing, the
/// tests and the proof renders all agree on the `kshv.me` corners.
pub fn pill_geometry(width: f64, height: f64, ear_width: f64) -> [Outline; 2] {
    let (x, y, w, h) = (0.5, 0.5, width - 1.0, height - 1.0);
    let ear = ear_width.clamp(0.0, (w - h).max(0.0));
    let right = h * 0.5;
    let outer_left = if ear > 0.0 {
        EAR_LEFT_RADIUS
    } else {
        CAPSULE_LEFT_RADIUS
    };
    [
        ((x, y, w, h), (outer_left, right)),
        ((x + ear, y, w - ear, h), (CAPSULE_LEFT_RADIUS, right)),
    ]
}

/// The capture pill: a soft rounded-square grip ear (`r = 13`) tucked behind the main
/// capsule, whose left corners are concentric with the source square (`10 + 5 = 15`) and
/// whose right end is a full semicircle around the `( ● Record )` capsule. Pixels outside
/// the silhouette stay at alpha 0 so Hyprland's `ignore_alpha` blur clips cleanly to it.
pub fn draw_pill_backdrop(
    cr: &cairo::Context,
    width: f64,
    height: f64,
    theme: GlassTheme,
    recording: bool,
    ear_width: f64,
) -> Result<(), cairo::Error> {
    clear(cr)?;
    if width < 4.0 || height < 4.0 {
        return Ok(());
    }
    let p = theme.palette();
    let [(outer, outer_r), (main, main_r)] = pill_geometry(width, height, ear_width);
    let (x, y, w, h) = outer;
    let has_ear = main.0 > outer.0;
    let path = |cr: &cairo::Context, (x, y, w, h): (f64, f64, f64, f64), (l, r): (f64, f64)| {
        asymmetric_rounded_rect(cr, x, y, w, h, l, r);
    };

    cr.save()?;
    path(cr, outer, outer_r);
    cr.clip();

    if has_ear {
        p.ear.set(cr);
        cr.paint()?;
        for (spread, share) in [(3.5, 0.35), (2.0, 0.40), (1.0, 0.45)] {
            let (mx, my, mw, mh) = main;
            path(
                cr,
                (mx - spread, my, mw + spread, mh),
                (main_r.0 + spread, main_r.1),
            );
            cr.set_source_rgba(0.0, 0.0, 0.0, p.ear_shadow * share);
            cr.fill()?;
        }
        cr.save()?;
        path(cr, main, main_r);
        cr.clip();
        cr.set_operator(cairo::Operator::Source);
        p.base.set(cr);
        cr.paint()?;
        cr.restore()?;
    } else {
        p.base.set(cr);
        cr.paint()?;
    }

    if recording {
        let g = cairo::LinearGradient::new(x, y, x + w, y + h);
        let danger = theme.danger();
        g.add_color_stop_rgba(0.0, danger.r, danger.g, danger.b, 0.10);
        g.add_color_stop_rgba(0.5, danger.r, danger.g, danger.b, 0.0);
        g.add_color_stop_rgba(1.0, danger.r, danger.g, danger.b, 0.05);
        cr.set_source(&g)?;
        cr.paint()?;
    }

    sheen(cr, &p, y, h)?;
    if has_ear {
        rim(cr, &p, main, main_r, 0.55)?;
    }
    rim(cr, &p, outer, outer_r, 1.0)?;
    cr.restore()?;
    ring(cr, &p, outer, outer_r);
    Ok(())
}

/// The vivid rounded square behind the active capture source.
pub fn draw_source_highlight(
    cr: &cairo::Context,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    theme: GlassTheme,
) -> Result<(), cairo::Error> {
    cr.save()?;
    rounded_rect(cr, x, y + 0.5, w, h, SOURCE_RADIUS);
    cr.set_source_rgba(0.0, 0.0, 0.0, 0.10);
    cr.fill()?;
    rounded_rect(cr, x, y, w, h, SOURCE_RADIUS);
    theme.accent_fill().set(cr);
    cr.fill_preserve()?;
    let g = cairo::LinearGradient::new(0.0, y, 0.0, y + h);
    g.add_color_stop_rgba(0.0, 1.0, 1.0, 1.0, 0.20);
    g.add_color_stop_rgba(0.5, 1.0, 1.0, 1.0, 0.0);
    g.add_color_stop_rgba(1.0, 0.0, 0.0, 0.0, 0.06);
    cr.set_source(&g)?;
    cr.fill()?;
    rounded_rect(cr, x + 0.5, y + 0.5, w - 1.0, h - 1.0, SOURCE_RADIUS - 0.5);
    let lip = cairo::LinearGradient::new(0.0, y, 0.0, y + h);
    lip.add_color_stop_rgba(0.0, 1.0, 1.0, 1.0, 0.38);
    lip.add_color_stop_rgba(0.3, 1.0, 1.0, 1.0, 0.0);
    cr.set_source(&lip)?;
    cr.set_line_width(1.0);
    cr.stroke()?;
    cr.restore()
}

/// The nested `( ● Record )` capsule.
pub fn draw_cta_capsule(
    cr: &cairo::Context,
    width: f64,
    height: f64,
    theme: GlassTheme,
    hovered: bool,
    pressed: bool,
) -> Result<(), cairo::Error> {
    if width < 4.0 || height < 4.0 {
        return Ok(());
    }
    let p = theme.palette();
    let (x, y, w, h) = (0.5, 0.5, width - 1.0, height - 1.0);
    let r = h * 0.5;
    cr.save()?;
    rounded_rect(cr, x, y, w, h, r);
    let fill = if hovered { p.cta_hover } else { p.cta_fill };
    fill.set(cr);
    cr.fill_preserve()?;
    if pressed {
        cr.set_source_rgba(0.0, 0.0, 0.0, 0.06);
        cr.fill_preserve()?;
    }
    p.cta_border.set(cr);
    cr.set_line_width(1.0);
    cr.stroke()?;
    rounded_rect(cr, x + 1.0, y + 1.0, w - 2.0, h - 2.0, r - 1.0);
    let lip = cairo::LinearGradient::new(0.0, y, 0.0, y + h);
    lip.add_color_stop_rgba(0.0, 1.0, 1.0, 1.0, p.cta_lip);
    lip.add_color_stop_rgba(0.28, 1.0, 1.0, 1.0, 0.0);
    lip.add_color_stop_rgba(1.0, 1.0, 1.0, 1.0, 0.0);
    cr.set_source(&lip)?;
    cr.set_line_width(1.0);
    cr.stroke()?;
    cr.restore()
}

/// A 1px vertical hairline, 3px dash / 3px gap.
pub fn draw_dashed_divider(
    cr: &cairo::Context,
    x: f64,
    y0: f64,
    y1: f64,
    color: Rgba,
) -> Result<(), cairo::Error> {
    cr.save()?;
    color.set(cr);
    let pixel = physical_pixel(cr);
    let x = pixel_center(x, pixel);
    let dash = (3.0 / pixel).round() * pixel;
    cr.set_line_width(pixel);
    cr.set_line_cap(cairo::LineCap::Butt);
    cr.set_dash(&[dash, dash], 0.0);
    cr.move_to(x, (y0 / pixel).round() * pixel);
    cr.line_to(x, (y1 / pixel).round() * pixel);
    cr.stroke()?;
    cr.restore()
}

/// Wraps `child` over a Cairo Liquid Glass panel that follows `theme`.
pub fn glass_surface<W: IsA<Widget>>(
    child: &W,
    radius: f64,
    theme: &Rc<Cell<GlassTheme>>,
) -> Overlay {
    let overlay = Overlay::new();
    let bg = DrawingArea::new();
    bg.add_css_class("glass-bg");
    bg.set_can_target(false);
    let theme = Rc::clone(theme);
    bg.set_draw_func(move |area, cr, w, h| {
        set_surface_scale(area, cr);
        let _ = draw_glass_panel(cr, f64::from(w), f64::from(h), radius, theme.get());
    });
    overlay.set_child(Some(&bg));
    overlay.add_overlay(child);
    overlay.set_measure_overlay(child, true);
    overlay
}

/// Redraws every Cairo surface under `root` after a theme change.
pub fn redraw_tree(root: &Widget) {
    if root.is::<DrawingArea>() {
        root.queue_draw();
    }
    let mut child = root.first_child();
    while let Some(c) = child {
        redraw_tree(&c);
        child = c.next_sibling();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(
        w: i32,
        h: i32,
        f: impl Fn(&cairo::Context) -> Result<(), cairo::Error>,
    ) -> Result<cairo::ImageSurface, Box<dyn std::error::Error>> {
        let surface = cairo::ImageSurface::create(cairo::Format::ARgb32, w, h)?;
        {
            let cr = cairo::Context::new(&surface)?;
            f(&cr)?;
        }
        surface.flush();
        Ok(surface)
    }

    fn alpha(surface: &mut cairo::ImageSurface, x: usize, y: usize) -> u8 {
        let stride = surface.stride() as usize;
        surface
            .data()
            .map(|d| d[y * stride + x * 4 + 3])
            .unwrap_or(255)
    }

    #[test]
    fn reduced_motion_accepts_hyprlands_boolean_and_legacy_integer_options() {
        use serde_json::json;
        assert!(animations_disabled(&json!({"bool": false})));
        assert!(!animations_disabled(&json!({"bool": true})));
        assert!(animations_disabled(&json!({"int": 0})));
        assert!(!animations_disabled(&json!({})));
    }

    #[test]
    fn pill_keeps_outside_corners_transparent_and_interior_legible_in_both_themes(
    ) -> Result<(), Box<dyn std::error::Error>> {
        for (theme, range) in [
            (GlassTheme::Light, 228..=238),
            (GlassTheme::Dark, 214..=224),
        ] {
            let mut s = render(420, 44, |cr| {
                draw_pill_backdrop(cr, 420.0, 44.0, theme, false, EAR_WIDTH)
            })?;
            for (x, y) in [(0, 0), (419, 0), (0, 43), (419, 43), (2, 2), (416, 40)] {
                assert_eq!(
                    alpha(&mut s, x, y),
                    0,
                    "{theme:?} corner ({x},{y}) must be clear"
                );
            }
            let mid = alpha(&mut s, 210, 22);
            assert!(
                range.contains(&mid),
                "{theme:?} interior alpha {mid} isn't legible glass"
            );
            let ear = alpha(&mut s, 10, 22);
            assert!(ear > mid && ear < 255, "{theme:?} ear alpha {ear}");
        }
        Ok(())
    }

    #[test]
    fn pill_uses_the_glass_radius_and_fits_the_rect() {
        assert_eq!(CAPSULE_LEFT_RADIUS, 14.0);
        let [(outer, outer_r), (main, main_r)] = pill_geometry(420.0, 44.0, EAR_WIDTH);
        assert_eq!(outer_r, (EAR_LEFT_RADIUS, outer.3 * 0.5));
        assert_eq!(main_r, (14.0, main.3 * 0.5));
        assert_eq!(main.0 - outer.0, EAR_WIDTH);
        assert_eq!(main.0 + main.2, outer.0 + outer.2);
        assert_eq!(fit_radii(100.0, 44.0, 15.0, 99.0), (15.0, 22.0));
        let (l, r) = fit_radii(20.0, 44.0, 15.0, 22.0);
        assert!((l + r - 20.0).abs() < 1e-9 && l < r);
        let cta_r = (44.0 - 2.0 * CAPSULE_INSET) * 0.5;
        assert_eq!(cta_r + CAPSULE_INSET, 22.0, "Record capsule is concentric");
    }

    #[test]
    fn pill_alpha_is_zero_everywhere_outside_the_asymmetric_silhouette(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let (w, h) = (300, 44);
        for theme in [GlassTheme::Light, GlassTheme::Dark] {
            let mut s = render(w, h, |cr| {
                draw_pill_backdrop(cr, f64::from(w), f64::from(h), theme, true, EAR_WIDTH)
            })?;
            let [(outer, (rl, rr)), _] = pill_geometry(f64::from(w), f64::from(h), EAR_WIDTH);
            let grown = (outer.0 - 1.5, outer.1 - 1.5, outer.2 + 3.0, outer.3 + 3.0);
            let mut inside = 0;
            for y in 0..h as usize {
                for x in 0..w as usize {
                    let c = (x as f64 + 0.5, y as f64 + 0.5);
                    let a = alpha(&mut s, x, y);
                    if !silhouette_contains(grown, rl + 1.5, rr + 1.5, c) {
                        assert_eq!(a, 0, "{theme:?} ({x},{y}) is outside but painted");
                    } else if silhouette_contains(outer, rl, rr, c) {
                        inside += 1;
                        assert!(a > 0, "{theme:?} ({x},{y}) is inside but clear");
                    }
                }
            }
            assert!(inside > w as usize * 40);
            let flat_left = alpha(&mut s, 1, 22);
            assert!(flat_left > 0, "the ear keeps a flat vertical left edge");
            let soft_corner = alpha(&mut s, 4, 4);
            assert!(
                soft_corner > 0,
                "13px ear corner is softer than a half-circle"
            );
        }
        Ok(())
    }

    #[test]
    fn squircle_corners_are_continuous_and_capsules_stay_round() {
        let (e, p) = corner_shape(10.0, 100.0);
        assert!((e - 17.0).abs() < 1e-9 && (p - ROUNDING_POWER).abs() < 1e-9);
        let (e, p) = corner_shape(22.0, 22.0);
        assert_eq!((e, p), (22.0, 2.0), "a capsule end is a true semicircle");
        let (e, p) = corner_shape(10.0, 13.0);
        assert!(
            e == 13.0 && p > 2.0 && p < ROUNDING_POWER,
            "squeezed: {e} {p}"
        );
        assert_eq!(corner_shape(0.0, 50.0).0, 0.0);
        // Power 4 hugs the box: its 45° point sits closer to the corner than a circle's,
        // and with the 1.7× reach the visual gap matches a radius-r circle within 10%.
        let r = 20.0;
        let (e, p) = corner_shape(r, 100.0);
        let (sx, _) = superellipse_point(0.0, 0.0, e, p, -3.0 * std::f64::consts::FRAC_PI_4);
        let squircle_gap = e - sx.abs();
        let circle_gap = r * (1.0 - std::f64::consts::FRAC_1_SQRT_2);
        assert!(
            (squircle_gap / circle_gap - 1.0).abs() < 0.10,
            "squircle gap {squircle_gap:.2} vs circle {circle_gap:.2}"
        );
        // G2: the curve leaves the edge flat — tangent and curvature both start at zero.
        let a0 = superellipse_point(0.0, 0.0, e, p, -std::f64::consts::FRAC_PI_2);
        let a1 = superellipse_point(0.0, 0.0, e, p, -std::f64::consts::FRAC_PI_2 + 0.02);
        assert!(
            (a1.1 - a0.1).abs() < 0.01,
            "flat at the edge: {a0:?} {a1:?}"
        );
    }

    #[test]
    fn input_bands_follow_the_silhouette_not_the_bounding_box() {
        let rect = (0.0, 0.0, 120.0, 44.0);
        let bands = silhouette_bands(rect, 13.0, 22.0);
        assert!(!bands.is_empty());
        let covers = |px: i32, py: i32| {
            bands
                .iter()
                .any(|&(x, y, w, h)| px >= x && px < x + w && py >= y && py < y + h)
        };
        assert!(!covers(0, 0), "top-left corner clicks through");
        assert!(!covers(119, 0), "top-right corner clicks through");
        assert!(!covers(119, 43), "bottom-right corner clicks through");
        assert!(covers(60, 22) && covers(1, 22) && covers(119, 22));
        let rows: i32 = bands.iter().map(|b| b.3).sum();
        assert_eq!(rows, 44, "every row is covered exactly once");
        assert!(bands.len() < 44, "equal rows merge into bands");
        for y in 0..44 {
            for x in 0..120 {
                let c = (f64::from(x) + 0.5, f64::from(y) + 0.5);
                assert_eq!(
                    covers(x, y),
                    silhouette_contains(rect, 13.0, 22.0, c),
                    "({x},{y})"
                );
            }
        }
    }

    #[test]
    fn glass_panel_corners_are_clear() -> Result<(), Box<dyn std::error::Error>> {
        for theme in [GlassTheme::Light, GlassTheme::Dark] {
            let mut s = render(200, 120, |cr| {
                draw_glass_panel(cr, 200.0, 120.0, 18.0, theme)
            })?;
            assert_eq!(alpha(&mut s, 0, 0), 0);
            assert_eq!(alpha(&mut s, 199, 119), 0);
            let mid = alpha(&mut s, 100, 60);
            assert!((180..=248).contains(&mid), "{theme:?} panel alpha {mid}");
        }
        Ok(())
    }

    #[test]
    fn theme_resolution_follows_precedence() {
        use GlassTheme::{Dark, Light};
        assert_eq!(
            resolve_theme(Some("light"), ThemePref::Dark, Some("dark"), None),
            Light
        );
        assert_eq!(
            resolve_theme(Some("auto"), ThemePref::Light, Some("dark"), None),
            Light
        );
        assert_eq!(
            resolve_theme(None, ThemePref::Auto, Some("light"), Some("'prefer-dark'")),
            Light
        );
        assert_eq!(
            resolve_theme(None, ThemePref::Auto, None, Some("'prefer-dark'")),
            Dark
        );
        assert_eq!(
            resolve_theme(None, ThemePref::Auto, None, Some("'prefer-light'")),
            Light
        );
        assert_eq!(
            resolve_theme(None, ThemePref::Auto, None, Some("'default'")),
            Light
        );
        assert_eq!(
            resolve_theme(None, ThemePref::Auto, None, Some("'weird'")),
            Dark
        );
        assert_eq!(resolve_theme(None, ThemePref::Auto, None, None), Dark);
    }

    #[test]
    fn kuwai_mode_reads_plain_file_then_look_state() -> Result<(), Box<dyn std::error::Error>> {
        let root = std::env::temp_dir().join(format!("reaper-kuwai-{}", std::process::id()));
        let look = root.join("kuwai/look/current");
        std::fs::create_dir_all(&look)?;
        std::fs::write(root.join("kuwai/look/state.json"), r#"{"mode":"theme"}"#)?;
        assert_eq!(kuwai_mode(&root), None);
        std::fs::write(look.join("palette.json"), r#"{"mode":"light"}"#)?;
        assert_eq!(kuwai_mode(&root).as_deref(), Some("light"));
        std::fs::write(root.join("kuwai/theme"), "dark\n")?;
        assert_eq!(kuwai_mode(&root).as_deref(), Some("dark"));
        std::fs::remove_dir_all(&root)?;
        Ok(())
    }
}
