use gtk4::prelude::*;
use gtk4::{gdk, gio, glib, CssProvider, Settings};
use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::rc::Rc;

const GTK_BASE_DPI: f64 = 96.0 * 1024.0;

pub struct TextScale {
    provider: CssProvider,
    applied: Cell<f64>,
    gtk: Settings,
    desktop: Option<gio::Settings>,
    kuwai: PathBuf,
    kuwai_watch: Option<gio::FileMonitor>,
}

fn kuwai_scale(path: &Path) -> Option<f64> {
    let raw = std::fs::read(path).ok()?;
    let config: serde_json::Value = serde_json::from_slice(&raw).ok()?;
    config["textScale"]
        .as_f64()
        .filter(|scale| (1.0..=2.0).contains(scale))
}

fn effective_scale(dpi: i32, gnome: Option<f64>, kuwai: Option<f64>) -> f64 {
    // GTK can already reflect the GNOME value. Using the larger explicit preference avoids
    // counting the same font adjustment twice, or shrinking text once kuwai asks for more.
    [Some(f64::from(dpi) / GTK_BASE_DPI), gnome, kuwai]
        .into_iter()
        .flatten()
        .filter(|scale| (0.5..=3.0).contains(scale) && *scale != 1.0)
        .reduce(f64::max)
        .unwrap_or(1.0)
}

fn scaled_css(css: &str, scale: f64) -> String {
    css.split_inclusive('\n')
        .map(|line| {
            let Some(px) = line
                .trim()
                .strip_prefix("font-size: ")
                .and_then(|value| value.strip_suffix("px;"))
                .and_then(|value| value.parse::<f64>().ok())
            else {
                return line.to_owned();
            };
            line.replace(&format!("{px}px"), &format!("{:.2}px", px * scale))
        })
        .collect()
}

impl TextScale {
    pub fn install(css: &'static str, priority: u32) -> Option<Rc<Self>> {
        let display = gdk::Display::default()?;
        let gtk = Settings::for_display(&display);
        let desktop = gio::SettingsSchemaSource::default()
            .and_then(|source| source.lookup("org.gnome.desktop.interface", true))
            .filter(|schema| schema.has_key("text-scaling-factor"))
            .map(|schema| gio::Settings::new_full(&schema, gio::SettingsBackend::NONE, None));
        let kuwai = glib::user_config_dir().join("kuwai/settings.json");
        let kuwai_watch = gio::File::for_path(&kuwai)
            .monitor_file(gio::FileMonitorFlags::WATCH_MOVES, gio::Cancellable::NONE)
            .ok();
        let scale = Rc::new(Self {
            provider: CssProvider::new(),
            applied: Cell::new(0.0),
            gtk,
            desktop,
            kuwai,
            kuwai_watch,
        });
        scale.apply(css);
        gtk4::style_context_add_provider_for_display(&display, &scale.provider, priority);
        let current = Rc::downgrade(&scale);
        scale.gtk.connect_gtk_xft_dpi_notify(move |_| {
            if let Some(current) = current.upgrade() {
                current.apply(css);
            }
        });
        if let Some(desktop) = &scale.desktop {
            let current = Rc::downgrade(&scale);
            desktop.connect_changed(Some("text-scaling-factor"), move |_, _| {
                if let Some(current) = current.upgrade() {
                    current.apply(css);
                }
            });
        }
        if let Some(watch) = &scale.kuwai_watch {
            let current = Rc::downgrade(&scale);
            watch.connect_changed(move |_, _, _, _| {
                if let Some(current) = current.upgrade() {
                    current.apply(css);
                }
            });
        }
        Some(scale)
    }

    fn apply(&self, css: &str) {
        let dpi = self.gtk.gtk_xft_dpi();
        let gnome = self
            .desktop
            .as_ref()
            .map(|settings| settings.double("text-scaling-factor"));
        let scale = effective_scale(dpi, gnome, kuwai_scale(&self.kuwai));
        if self.applied.replace(scale) != scale {
            self.provider.load_from_string(&scaled_css(css, scale));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_scale_honours_all_sources_once_and_preserves_logical_geometry() {
        assert_eq!(effective_scale(-1, None, None), 1.0);
        assert_eq!(effective_scale(122880, None, None), 1.25);
        assert_eq!(effective_scale(98304, Some(1.5), None), 1.5);
        assert_eq!(effective_scale(147456, Some(1.5), None), 1.5);
        assert_eq!(effective_scale(122880, Some(1.25), Some(1.5)), 1.5);
        assert_eq!(effective_scale(98304, Some(0.8), None), 0.8);
        let css = scaled_css(
            "  font-size: 11px;\n  padding: 12px;\n  font-size: 12px;\n",
            1.25,
        );
        assert_eq!(
            css,
            "  font-size: 13.75px;\n  padding: 12px;\n  font-size: 15.00px;\n"
        );
    }
}
