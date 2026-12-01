use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub fn to_slurp_geometry(self) -> String {
        format!("{},{} {}x{}", self.x, self.y, self.width.max(1), self.height.max(1))
    }

    pub fn contains(self, px: f64, py: f64) -> bool {
        px >= self.x as f64
            && py >= self.y as f64
            && px <= (self.x + self.width) as f64
            && py <= (self.y + self.height) as f64
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HyprMonitor {
    pub name: String,
    pub width: i32,
    pub height: i32,
    pub x: i32,
    pub y: i32,
    pub scale: f64,
    #[serde(rename = "refreshRate")]
    pub refresh_rate: f64,
    pub focused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HyprClient {
    pub address: String,
    pub class: String,
    pub title: String,
    pub at: [i32; 2],
    pub size: [i32; 2],
    #[serde(default)]
    pub mapped: bool,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub floating: bool,
}

impl HyprClient {
    pub fn rect(&self) -> Rect {
        Rect {
            x: self.at[0],
            y: self.at[1],
            width: self.size[0],
            height: self.size[1],
        }
    }
}

pub fn list_monitors() -> Vec<HyprMonitor> {
    let Ok(out) = Command::new("hyprctl").args(["monitors", "-j"]).output() else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    serde_json::from_slice(&out.stdout).unwrap_or_default()
}

pub fn focused_monitor() -> Option<HyprMonitor> {
    let mons = list_monitors();
    mons.iter().find(|m| m.focused).cloned().or_else(|| mons.into_iter().next())
}

pub fn list_clients() -> Vec<HyprClient> {
    let Ok(out) = Command::new("hyprctl").args(["clients", "-j"]).output() else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    serde_json::from_slice(&out.stdout).unwrap_or_default()
}

pub fn active_window() -> Option<HyprClient> {
    let Ok(out) = Command::new("hyprctl").args(["activewindow", "-j"]).output() else {
        return None;
    };
    if !out.status.success() {
        return None;
    }
    let client: HyprClient = serde_json::from_slice(&out.stdout).ok()?;
    if client.address.is_empty() || client.size[0] <= 0 || client.size[1] <= 0 {
        return None;
    }
    Some(client)
}

pub fn cursor_position() -> Option<(f64, f64)> {
    let Ok(out) = Command::new("hyprctl").arg("cursorpos").output() else {
        return None;
    };
    if !out.status.success() {
        return None;
    }
    parse_cursorpos(&String::from_utf8_lossy(&out.stdout))
}

pub fn parse_cursorpos(raw: &str) -> Option<(f64, f64)> {
    let (xs, ys) = raw.trim().split_once(',')?;
    let x = xs.trim().parse::<f64>().ok()?;
    let y = ys.trim().parse::<f64>().ok()?;
    Some((x, y))
}
