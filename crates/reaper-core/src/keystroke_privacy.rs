//! Which keystroke labels a take may keep.
//!
//! kuwai's `binds.lua` sends only modifier chords and nothing while a password window is
//! focused, but any program can emit `reaperkey:` on Hyprland's event socket. The bridge
//! keeps its own check so a label that isn't a chord, or one sent while a sensitive window
//! has focus, is never written into a take.

const MODIFIERS: [&str; 4] = ["Super", "Ctrl", "Alt", "Shift"];

const NAMED_KEYS: &[&str] = &[
    "Esc",
    "Backspace",
    "Tab",
    "Enter",
    "Space",
    "Up",
    "Down",
    "Left",
    "Right",
    "Del",
    "Home",
    "End",
    "PgUp",
    "PgDn",
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "F8",
    "F9",
    "F10",
    "F11",
    "F12",
];

/// Window classes kuwai treats as sensitive (`sensitive_classes` in `binds.lua`).
const SENSITIVE_CLASSES: &[&str] = &[
    "pinentry",
    "polkit",
    "askpass",
    "1password",
    "bitwarden",
    "keepass",
    "proton",
    "kwallet",
    "gcr-prompter",
    "gnome-keyring",
    "hyprlock",
    "kuwai-auth",
];

/// Window titles kuwai treats as sensitive (`sensitive_titles` in `binds.lua`).
const SENSITIVE_TITLES: &[&str] = &[
    "password",
    "passphrase",
    "unlock",
    "sign in",
    "authenticate",
];

/// True for `Mod + … + Key` with at least one of Super, Ctrl or Alt, each modifier at most
/// once, and a single printable character or a named key last. Plain text never passes.
pub fn is_shortcut_label(label: &str) -> bool {
    let trimmed = label.trim();
    if trimmed.is_empty()
        || trimmed.len() > 48
        || !trimmed.bytes().all(|b| (0x20..0x7f).contains(&b))
    {
        return false;
    }
    let parts: Vec<&str> = trimmed.split(" + ").collect();
    let Some((key, mods)) = parts.split_last() else {
        return false;
    };
    if mods.is_empty() || mods.len() > MODIFIERS.len() {
        return false;
    }
    let mut seen = [false; 4];
    for m in mods {
        let Some(i) = MODIFIERS.iter().position(|name| name == m) else {
            return false;
        };
        if seen[i] {
            return false;
        }
        seen[i] = true;
    }
    if !(seen[0] || seen[1] || seen[2]) {
        return false;
    }
    let single = key.len() == 1 && key.bytes().all(|b| b.is_ascii_graphic());
    single || NAMED_KEYS.contains(key)
}

/// True when a window of this class or title is one where typing must not be recorded.
pub fn is_sensitive_window(class: &str, title: &str) -> bool {
    let class = class.to_ascii_lowercase();
    let title = title.to_ascii_lowercase();
    SENSITIVE_CLASSES.iter().any(|p| class.contains(p))
        || SENSITIVE_TITLES.iter().any(|p| title.contains(p))
}

/// The focused window as the event socket last reported it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FocusedWindow {
    /// No `activewindow` event yet: ask Hyprland when a key arrives.
    Unknown,
    /// Hyprland said nothing has focus (an empty workspace, a lock screen).
    Nothing,
    Window {
        class: String,
        title: String,
    },
}

impl FocusedWindow {
    /// From the payload of an `activewindow>>class,title` event.
    pub fn from_event(payload: &str) -> Self {
        let (class, title) = payload.split_once(',').unwrap_or((payload, ""));
        if class.is_empty() && title.is_empty() {
            Self::Nothing
        } else {
            Self::Window {
                class: class.to_string(),
                title: title.to_string(),
            }
        }
    }

    /// Whether a keystroke may be kept while this window has focus. With nothing focused it
    /// may not, as in kuwai: that is what a lock screen looks like.
    pub fn allows_keystrokes(&self, query: impl FnOnce() -> Option<(String, String)>) -> bool {
        match self {
            Self::Window { class, title } => !is_sensitive_window(class, title),
            Self::Nothing => false,
            Self::Unknown => {
                query().is_some_and(|(class, title)| !is_sensitive_window(&class, &title))
            }
        }
    }
}

/// Whether the event-socket listener keeps a `reaperkey:` label.
pub fn keep_keystroke(
    label: &str,
    focus: &FocusedWindow,
    query: impl FnOnce() -> Option<(String, String)>,
) -> bool {
    is_shortcut_label(label) && focus.allows_keystrokes(query)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_modifier_chords_are_keystrokes() {
        for ok in [
            "Ctrl + C",
            "Super + Shift + K",
            "Ctrl + Alt + F12",
            "Super + Ctrl + Alt + Shift + Del",
            "Ctrl + /",
            "Alt + Space",
        ] {
            assert!(is_shortcut_label(ok), "{ok}");
        }
        for bad in [
            "",
            "secretpassword123",
            "hunter2",
            "Shift + A",
            "Ctrl + Ctrl + C",
            "Ctrl + ",
            "Ctrl + Alt",
            "Ctrl + Enter2",
            "Ctrl + é",
            "Ctrl + AB",
            "Hyper + K",
        ] {
            assert!(!is_shortcut_label(bad), "{bad:?}");
        }
    }

    #[test]
    fn every_label_kuwai_sends_is_kept() {
        let keys = [
            "Esc",
            "Backspace",
            "Tab",
            "Enter",
            "Space",
            "Up",
            "Left",
            "Right",
            "Down",
            "Del",
            "F1",
            "F12",
            "1",
            "0",
            "-",
            "=",
            "Q",
            "[",
            "]",
            ";",
            "'",
            "`",
            "\\",
            ",",
            ".",
            "/",
        ];
        for key in keys {
            assert!(
                is_shortcut_label(&format!("Super + Ctrl + Alt + Shift + {key}")),
                "{key}"
            );
        }
    }

    #[test]
    fn password_windows_hold_keystrokes_back() {
        assert!(is_sensitive_window("Bitwarden", "Vault"));
        assert!(is_sensitive_window("pinentry-gtk-2", ""));
        assert!(is_sensitive_window("firefox", "Sign in — Example"));
        assert!(!is_sensitive_window("kitty", "~/Projects/reaper"));

        let kitty = FocusedWindow::from_event("kitty,~/Projects/reaper");
        assert!(keep_keystroke("Ctrl + K", &kitty, || None));
        let prompt =
            FocusedWindow::from_event("org.kde.polkit-kde-authentication-agent-1,Authenticate");
        assert!(!keep_keystroke("Ctrl + K", &prompt, || None));
        assert!(!keep_keystroke(
            "Ctrl + K",
            &FocusedWindow::from_event(","),
            || None
        ));
        assert!(!keep_keystroke("hunter2", &kitty, || None));
    }

    #[test]
    fn an_unknown_focus_asks_hyprland_once() {
        let ask = || Some(("kitty".to_string(), "shell".to_string()));
        assert!(keep_keystroke("Ctrl + K", &FocusedWindow::Unknown, ask));
        let locked = || Some(("hyprlock".to_string(), String::new()));
        assert!(!keep_keystroke("Ctrl + K", &FocusedWindow::Unknown, locked));
        assert!(!keep_keystroke("Ctrl + K", &FocusedWindow::Unknown, || {
            None
        }));
    }
}
