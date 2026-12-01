#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use reaper_core::capture::{
    copy_png_bytes_to_clipboard, CaptureCapabilities, RecordStartOptions, RecorderController,
    RecordingStatus, ScreenshotOptions,
};
use reaper_core::export::{export_video, ExportOptions, ExportResult};
use reaper_core::project::{
    exports_dir, list_projects, load_project, projects_dir, save_project, ProjectSummary,
    ReaperProject, ScreenshotProject, VideoProject,
};
use std::fs;
use std::sync::Arc;
use tauri::State;

struct AppState {
    ctrl: Arc<RecorderController>,
}

#[tauri::command]
fn get_capabilities(state: State<AppState>) -> CaptureCapabilities {
    state.ctrl.capabilities()
}

#[tauri::command]
fn get_status(state: State<AppState>) -> RecordingStatus {
    state.ctrl.status()
}

#[tauri::command]
fn list_projects_cmd() -> Vec<ProjectSummary> {
    list_projects(&projects_dir())
}

#[tauri::command]
fn save_project_cmd(project: ReaperProject) -> Result<(), String> {
    save_project(&projects_dir(), &project)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn take_screenshot(state: State<AppState>, opts: ScreenshotOptions) -> Result<ScreenshotProject, String> {
    state.ctrl.take_screenshot(opts)
}

#[tauri::command]
fn start_recording(state: State<AppState>, opts: RecordStartOptions) -> Result<RecordingStatus, String> {
    state.ctrl.start_recording(opts)
}

#[tauri::command]
fn stop_recording(state: State<AppState>) -> Result<VideoProject, String> {
    state.ctrl.stop_recording()
}

#[tauri::command]
fn toggle_pause(state: State<AppState>) -> Result<RecordingStatus, String> {
    state.ctrl.toggle_pause()
}

#[tauri::command]
fn export_png_cmd(data_url: String, filename: String, copy: bool) -> Result<serde_json::Value, String> {
    let b64 = data_url.split_once(',').map(|(_, b)| b).unwrap_or(&data_url);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())?;
    if copy {
        let _ = copy_png_bytes_to_clipboard(&bytes);
    }
    let out = exports_dir().join(filename);
    fs::write(&out, &bytes).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "path": out.to_string_lossy(), "copied": copy }))
}

#[tauri::command]
fn export_video_cmd(project_id: String, options: ExportOptions) -> Result<ExportResult, String> {
    match load_project(&projects_dir(), &project_id).map_err(|e| e.to_string())? {
        ReaperProject::Video(v) => export_video(&v, &options),
        _ => Err("project is not a video".into()),
    }
}

fn main() {
    tauri::Builder::default()
        .manage(AppState {
            ctrl: Arc::new(RecorderController::new()),
        })
        .invoke_handler(tauri::generate_handler![
            get_capabilities,
            get_status,
            list_projects_cmd,
            save_project_cmd,
            take_screenshot,
            start_recording,
            stop_recording,
            toggle_pause,
            export_png_cmd,
            export_video_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Reaper");
}
