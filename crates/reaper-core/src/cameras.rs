use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CameraDevice {
    pub device: String,
    pub name: String,
    pub is_virtual: bool,
    pub is_iphone_candidate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CameraInventory {
    pub devices: Vec<CameraDevice>,
    pub has_v4l2loopback: bool,
    pub has_usbmuxd: bool,
    pub iphone_bridge_hint: String,
}

pub fn list_cameras() -> CameraInventory {
    let mut devices = Vec::new();
    if let Ok(entries) = fs::read_dir("/sys/class/video4linux") {
        let mut names: Vec<String> = entries
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| n.starts_with("video"))
            .collect();
        names.sort();
        for node in names {
            let sys_name = fs::read_to_string(format!("/sys/class/video4linux/{node}/name"))
                .unwrap_or_else(|_| node.clone())
                .trim()
                .to_string();
            let lower = sys_name.to_ascii_lowercase();
            let is_virtual = lower.contains("loopback")
                || lower.contains("v4l2")
                || lower.contains("droidcam")
                || lower.contains("iriun")
                || lower.contains("camo")
                || lower.contains("iphone")
                || lower.contains("reaper");
            let is_iphone_candidate = lower.contains("iphone")
                || lower.contains("camo")
                || lower.contains("iriun")
                || lower.contains("droidcam")
                || lower.contains("reaper");
            devices.push(CameraDevice {
                device: format!("/dev/{node}"),
                name: sys_name,
                is_virtual,
                is_iphone_candidate,
            });
        }
    }

    let has_v4l2loopback = Path::new("/sys/module/v4l2loopback").exists();
    let has_usbmuxd = Command::new("which")
        .arg("iproxy")
        .output()
        .is_ok_and(|o| o.status.success());

    CameraInventory {
        devices,
        has_v4l2loopback,
        has_usbmuxd,
        iphone_bridge_hint: "Run `reaper iphone-cam --url rtsp://<iphone-ip>:8554/live` or paste a VDO.Ninja / local MJPEG URL directly in Studio.".into(),
    }
}
