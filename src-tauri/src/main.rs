#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use reaper_core::capture::{
    copy_png_bytes_to_clipboard, CaptureCapabilities, RecordStartOptions, RecorderController,
    RecordingStatus, ReplayOptions, ScreenshotOptions,
};
use reaper_core::export::{export_video, ExportOptions, ExportResult};
use reaper_core::hypr::HyprClient;
use reaper_core::project::{
    delete_project, exports_dir, list_projects_full, load_project, media_dir, projects_dir,
    sanitize_filename, save_project, validate_project_id, ReaperProject, ScreenshotProject,
    VideoProject,
};
use std::fs;
use std::sync::Arc;
use tauri::State;

struct AppState {
    ctrl: Arc<RecorderController>,
}

#[tauri::command]
async fn get_capabilities(state: State<'_, AppState>) -> Result<CaptureCapabilities, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.capabilities())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_windows_cmd(state: State<'_, AppState>) -> Result<Vec<HyprClient>, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.windows())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_status(state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.status())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_projects_cmd() -> Result<Vec<ReaperProject>, String> {
    tauri::async_runtime::spawn_blocking(|| list_projects_full(&projects_dir()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_project_cmd(project: ReaperProject) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        save_project(&projects_dir(), &project)
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_project_cmd(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        delete_project(&projects_dir(), &id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn take_screenshot(
    state: State<'_, AppState>,
    opts: ScreenshotOptions,
) -> Result<ScreenshotProject, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.take_screenshot(opts))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_recording(
    state: State<'_, AppState>,
    opts: RecordStartOptions,
) -> Result<RecordingStatus, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.start_recording(opts))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn stop_recording(state: State<'_, AppState>) -> Result<VideoProject, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.stop_recording())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn toggle_pause(state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.toggle_pause())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn record_click_cmd(state: State<'_, AppState>, button: Option<String>) -> Result<(), String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.record_click(button))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_replay_cmd(
    state: State<'_, AppState>,
    opts: ReplayOptions,
) -> Result<RecordingStatus, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.start_replay(opts))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_replay_cmd(state: State<'_, AppState>) -> Result<String, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.save_replay())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn stop_replay_cmd(state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    let ctrl = Arc::clone(&state.ctrl);
    tauri::async_runtime::spawn_blocking(move || ctrl.stop_replay())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_webcam_cmd(project_id: String, data_url: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_id = validate_project_id(&project_id)?;
        let b64 = data_url.split_once(',').map(|(_, b)| b).unwrap_or(&data_url);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| e.to_string())?;
        let out = media_dir().join(format!("{safe_id}.webcam.webm"));
        fs::write(&out, &bytes).map_err(|e| e.to_string())?;
        Ok(serde_json::json!({ "webcam_path": out.to_string_lossy() }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_png_cmd(
    data_url: String,
    filename: String,
    copy: bool,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_name = sanitize_filename(&filename)?;
        let b64 = data_url.split_once(',').map(|(_, b)| b).unwrap_or(&data_url);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| e.to_string())?;
        let copied = if copy {
            copy_png_bytes_to_clipboard(&bytes).is_ok()
        } else {
            false
        };
        let out = exports_dir().join(safe_name);
        fs::write(&out, &bytes).map_err(|e| e.to_string())?;
        Ok(serde_json::json!({ "path": out.to_string_lossy(), "copied": copied }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_video_cmd(
    project_id: String,
    options: ExportOptions,
) -> Result<ExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match load_project(&projects_dir(), &project_id).map_err(|e| e.to_string())? {
            ReaperProject::Video(v) => export_video(&v, &options),
            _ => Err("project is not a video".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .manage(AppState {
            ctrl: Arc::new(RecorderController::new()),
        })
        .invoke_handler(tauri::generate_handler![
            get_capabilities,
            list_windows_cmd,
            get_status,
            list_projects_cmd,
            save_project_cmd,
            delete_project_cmd,
            take_screenshot,
            start_recording,
            stop_recording,
            toggle_pause,
            record_click_cmd,
            start_replay_cmd,
            save_replay_cmd,
            stop_replay_cmd,
            save_webcam_cmd,
            export_png_cmd,
            export_video_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Reaper");
}
