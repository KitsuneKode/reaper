//! The look of every screenshot mark, read from the studio's own table
//! (`src/editor/markSpec.ts`, mirrored to `tests/fixtures/mark-spec.json`). The studio is the
//! spec; Quick Annotate draws from these numbers so both paint the same mark the same way.
//! Unknown keys fail to parse, so a new studio key fails the tests until Cairo reads it.

use crate::glass::Rgba;
use serde::Deserialize;
use std::sync::LazyLock;

const JSON: &str = include_str!("../../../tests/fixtures/mark-spec.json");

#[expect(
    clippy::expect_used,
    reason = "the table is compiled in, and every test run parses it first"
)]
pub static SPEC: LazyLock<MarkSpec> =
    LazyLock::new(|| serde_json::from_str(JSON).expect("tests/fixtures/mark-spec.json parses"));

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MarkSpec {
    pub unit_basis: f64,
    pub unit_min: f64,
    pub stroke_per_width: f64,
    pub stroke_widths: BySize,
    pub sizes: BySize,
    pub shadow: Shadow,
    pub arrow: Arrow,
    pub rect: Radius,
    pub highlight: Highlight,
    pub spotlight: Spotlight,
    pub redact: Redact,
    pub step: Step,
    pub text: Text,
    pub ink: Ink,
    pub font_family: String,
    pub mono_family: String,
    pub colors: Vec<Swatch>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BySize {
    pub thin: f64,
    pub regular: f64,
    pub bold: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Shadow {
    pub dy: f64,
    pub alpha: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Arrow {
    pub head: f64,
    pub head_max_of_length: f64,
    pub wing: f64,
    pub wing_max_of_length: f64,
    pub wing_min: f64,
    pub sweep: f64,
    pub tail: f64,
    pub neck: f64,
    pub shadow_spread: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Radius {
    pub radius: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Highlight {
    pub alpha: f64,
    pub radius: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Spotlight {
    #[serde(deserialize_with = "color")]
    pub dim: Rgba,
    pub radius: f64,
    #[serde(deserialize_with = "color")]
    pub line: Rgba,
    pub line_width: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Redact {
    pub radius: f64,
    #[serde(deserialize_with = "color")]
    pub solid: Rgba,
    #[serde(deserialize_with = "color")]
    pub pending: Rgba,
    pub pixelate_cell: f64,
    pub pixelate_cell_min: f64,
    pub blur_coarse: f64,
    pub blur_coarse_min: f64,
    pub blur_fine: f64,
    pub blur_fine_min: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Spread {
    pub spread: f64,
    #[serde(default)]
    pub dy: f64,
    pub alpha: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Step {
    pub radius: f64,
    pub ring: f64,
    #[serde(deserialize_with = "color")]
    pub ring_color: Rgba,
    pub font_size: f64,
    pub font_weight: i32,
    pub long_number_scale: f64,
    pub baseline_nudge: f64,
    pub shadows: Vec<Spread>,
    pub shadow_dy: f64,
    pub sheen_top: f64,
    pub sheen_stop: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Text {
    pub font_size: f64,
    pub line_height: f64,
    pub height: f64,
    pub pad_x: f64,
    pub radius: f64,
    pub baseline_nudge: f64,
    pub shadows: Vec<Spread>,
    pub sheen_top: f64,
    pub sheen_stop: f64,
    pub outline: Outline,
    pub faces: Faces,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Outline {
    #[serde(deserialize_with = "color")]
    pub color: Rgba,
    pub width_of_font: f64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Faces {
    pub sans: Face,
    pub display: Face,
    pub mono: Face,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Face {
    pub label: String,
    pub weight: i32,
    pub tracking: f64,
    pub mono: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Ink {
    pub luma_threshold: f64,
    #[serde(deserialize_with = "color")]
    pub dark: Rgba,
    #[serde(deserialize_with = "color")]
    pub light: Rgba,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Swatch {
    #[serde(deserialize_with = "color")]
    pub value: Rgba,
    pub label: String,
}

/// `#RRGGBB` or `rgba(r, g, b, a)`, the two forms the studio's table uses.
pub fn parse_color(s: &str) -> Option<Rgba> {
    let s = s.trim();
    if let Some(hex) = s.strip_prefix('#') {
        if hex.len() != 6 {
            return None;
        }
        let v = u32::from_str_radix(hex, 16).ok()?;
        let [_, r, g, b] = v.to_be_bytes();
        return Some(Rgba::rgb8(r, g, b, 1.0));
    }
    let inner = s.strip_prefix("rgba(")?.strip_suffix(')')?;
    let parts: Vec<f64> = inner
        .split(',')
        .map(|p| p.trim().parse().ok())
        .collect::<Option<_>>()?;
    let [r, g, b, a] = parts.as_slice() else {
        return None;
    };
    Some(Rgba::new(r / 255.0, g / 255.0, b / 255.0, *a))
}

fn color<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Rgba, D::Error> {
    let s = String::deserialize(d)?;
    parse_color(&s).ok_or_else(|| serde::de::Error::custom(format!("not a colour: {s}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_studio_table_parses_with_every_key_read() {
        assert_eq!(SPEC.unit_basis, 1440.0);
        assert_eq!(SPEC.colors.len(), 6);
        assert!(SPEC.text.faces.mono.mono);
    }

    #[test]
    fn colours_parse_both_ways() {
        assert_eq!(
            parse_color("#FF453A"),
            Some(Rgba::rgb8(0xff, 0x45, 0x3a, 1.0))
        );
        assert_eq!(
            parse_color("rgba(8, 8, 12, 0.56)"),
            Some(Rgba::new(8.0 / 255.0, 8.0 / 255.0, 12.0 / 255.0, 0.56))
        );
        assert_eq!(parse_color("blue"), None);
    }
}
