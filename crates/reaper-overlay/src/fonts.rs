//! The typefaces the overlay is designed in, shipped inside the binary and installed once
//! into the user's font folder so Pango finds them even when the system has none.

use gtk4::glib;
use std::fs;
use std::io::{self, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The family names the bundled files register, as the proofs and `TextFont` ask for them.
#[cfg(test)]
pub const GEIST: &str = "Geist";
#[cfg(test)]
pub const GEIST_MONO: &str = "Geist Mono";
#[cfg(test)]
pub const INSTRUMENT_SERIF: &str = "Instrument Serif";

const BUNDLED: [(&str, &[u8]); 4] = [
    (
        "Geist.ttf",
        include_bytes!("../../../assets/fonts/Geist.ttf"),
    ),
    (
        "GeistMono.ttf",
        include_bytes!("../../../assets/fonts/GeistMono.ttf"),
    ),
    (
        "InstrumentSerif-Regular.ttf",
        include_bytes!("../../../assets/fonts/InstrumentSerif-Regular.ttf"),
    ),
    (
        "InstrumentSerif-Italic.ttf",
        include_bytes!("../../../assets/fonts/InstrumentSerif-Italic.ttf"),
    ),
];

/// `$XDG_DATA_HOME/fonts/reaper`, which fontconfig's default user folder already covers.
pub fn font_dir() -> PathBuf {
    glib::user_data_dir().join("fonts").join("reaper")
}

/// Installs any bundled face that is missing or differs in size, and refreshes the
/// fontconfig cache only when something was written; a no-op after the first run.
pub fn ensure_bundled_fonts() {
    let dir = font_dir();
    match install_into(&dir) {
        Ok(0) => {}
        Ok(_) => {
            let _ = Command::new("fc-cache")
                .arg("-f")
                .arg(&dir)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        Err(error) => eprintln!("reaper-overlay: couldn't install bundled fonts: {error}"),
    }
}

/// Writes the faces `dir` lacks, each through a temporary file renamed into place, and
/// returns how many were written.
fn install_into(dir: &Path) -> io::Result<usize> {
    let mut written = 0;
    for (name, bytes) in BUNDLED {
        let target = dir.join(name);
        if fs::metadata(&target).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64) {
            continue;
        }
        if written == 0 {
            fs::create_dir_all(dir)?;
        }
        let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
        let result = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o644)
            .open(&tmp)
            .and_then(|mut file| {
                file.write_all(bytes)?;
                file.set_permissions(fs::Permissions::from_mode(0o644))?;
                file.sync_all()
            })
            .and_then(|()| fs::rename(&tmp, &target));
        if let Err(error) = result {
            let _ = fs::remove_file(&tmp);
            return Err(error);
        }
        written += 1;
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_faces_are_real_truetype_files() {
        for (name, bytes) in BUNDLED {
            assert!(bytes.len() > 10_000, "{name} is too small to be a font");
            assert_eq!(&bytes[..4], &[0, 1, 0, 0], "{name} is not a TrueType file");
        }
    }

    #[test]
    fn text_faces_and_theme_name_the_bundled_families() {
        use crate::quick_annotate::TextFont;
        assert_eq!(TextFont::Sans.primary(), GEIST);
        assert_eq!(TextFont::Display.primary(), GEIST);
        assert_eq!(TextFont::Mono.primary(), GEIST_MONO);
        assert_eq!(TextFont::Serif.primary(), INSTRUMENT_SERIF);
        let css = include_str!("theme.css");
        for line in css.lines().filter(|l| l.contains("font-family")) {
            let first = line
                .split_once(':')
                .and_then(|(_, v)| v.split(',').next())
                .map(|f| f.trim().trim_matches('"'));
            assert!(
                matches!(first, Some(GEIST | GEIST_MONO | INSTRUMENT_SERIF)),
                "{line}"
            );
        }
    }

    #[test]
    fn installs_once_then_only_repairs_what_changed() -> io::Result<()> {
        let dir = std::env::temp_dir().join(format!("reaper-fonts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(install_into(&dir)?, BUNDLED.len());
        for (name, bytes) in BUNDLED {
            let meta = fs::metadata(dir.join(name))?;
            assert_eq!(meta.len(), bytes.len() as u64, "{name}");
            assert_eq!(meta.permissions().mode() & 0o777, 0o644, "{name}");
        }
        assert_eq!(install_into(&dir)?, 0, "a second start writes nothing");

        fs::write(dir.join("GeistMono.ttf"), b"truncated")?;
        fs::remove_file(dir.join("InstrumentSerif-Italic.ttf"))?;
        assert_eq!(install_into(&dir)?, 2, "only the damaged and missing faces");
        let leftovers = fs::read_dir(&dir)?
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .count();
        assert_eq!(leftovers, 0, "no temporary files are left behind");
        fs::remove_dir_all(&dir)
    }
}
