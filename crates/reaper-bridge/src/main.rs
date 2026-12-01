use base64::Engine;
use reaper_core::capture::{
    copy_png_bytes_to_clipboard, RecordStartOptions, RecorderController, ScreenshotOptions,
};
use reaper_core::export::{export_video, ExportOptions};
use reaper_core::project::{
    delete_project, exports_dir, list_projects, load_project, projects_dir, save_project,
    ReaperProject,
};
use serde::Deserialize;
use std::fs;
use std::sync::Arc;
use tiny_http::{Header, Method, Response, Server};

#[derive(Deserialize)]
struct SavePngPayload {
    data_url: String,
    filename: Option<String>,
    copy: Option<bool>,
}

#[derive(Deserialize)]
struct ExportPayload {
    project_id: String,
    options: ExportOptions,
}

fn json_response(status: u16, body: String) -> Response<std::io::Cursor<Vec<u8>>> {
    let mut resp = Response::from_string(body).with_status_code(status);
    let _ = resp.add_header(Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap());
    let _ = resp.add_header(Header::from_bytes(&b"Access-Control-Allow-Origin"[..], &b"*"[..]).unwrap());
    let _ = resp.add_header(Header::from_bytes(&b"Access-Control-Allow-Headers"[..], &b"Content-Type"[..]).unwrap());
    let _ = resp.add_header(Header::from_bytes(&b"Access-Control-Allow-Methods"[..], &b"GET,POST,DELETE,OPTIONS"[..]).unwrap());
    resp
}

fn decode_png_data_url(raw: &str) -> Result<Vec<u8>, String> {
    let b64 = raw.split_once(",").map(|(_, b)| b).unwrap_or(raw);
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("invalid base64 png: {e}"))
}

fn main() {
    let port: u16 = std::env::var("REAPER_BRIDGE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(1421);
    let addr = format!("127.0.0.1:{port}");
    let server = Server::http(&addr).expect("bind reaper-bridge");
    eprintln!("reaper-bridge listening on http://{addr}");
    let ctrl = Arc::new(RecorderController::new());

    for mut req in server.incoming_requests() {
        if *req.method() == Method::Options {
            let _ = req.respond(json_response(204, String::new()));
            continue;
        }
        let url = req.url().to_string();
        let method = req.method().clone();
        let mut body = String::new();
        let _ = req.as_reader().read_to_string(&mut body);

        let resp = match (method, url.as_str()) {
            (Method::Get, "/api/capabilities") => {
                json_response(200, serde_json::to_string(&ctrl.capabilities()).unwrap())
            }
            (Method::Get, "/api/status") => {
                json_response(200, serde_json::to_string(&ctrl.status()).unwrap())
            }
            (Method::Get, "/api/projects") => {
                json_response(200, serde_json::to_string(&list_projects(&projects_dir())).unwrap())
            }
            (Method::Get, p) if p.starts_with("/api/projects/") => {
                let id = p.trim_start_matches("/api/projects/");
                match load_project(&projects_dir(), id) {
                    Ok(proj) => json_response(200, serde_json::to_string(&proj).unwrap()),
                    Err(e) => json_response(404, serde_json::json!({"error": e.to_string()}).to_string()),
                }
            }
            (Method::Post, "/api/projects") => match serde_json::from_str::<ReaperProject>(&body) {
                Ok(proj) => match save_project(&projects_dir(), &proj) {
                    Ok(_) => json_response(200, serde_json::to_string(&proj).unwrap()),
                    Err(e) => json_response(500, serde_json::json!({"error": e.to_string()}).to_string()),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string()),
            },
            (Method::Delete, p) if p.starts_with("/api/projects/") => {
                let id = p.trim_start_matches("/api/projects/");
                match delete_project(&projects_dir(), id) {
                    Ok(_) => json_response(200, serde_json::json!({"ok": true}).to_string()),
                    Err(e) => json_response(500, serde_json::json!({"error": e.to_string()}).to_string()),
                }
            }
            (Method::Post, "/api/screenshot") => match serde_json::from_str::<ScreenshotOptions>(&body) {
                Ok(opts) => match ctrl.take_screenshot(opts) {
                    Ok(shot) => json_response(200, serde_json::to_string(&shot).unwrap()),
                    Err(e) => json_response(400, serde_json::json!({"error": e}).to_string()),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string()),
            },
            (Method::Post, "/api/record/start") => match serde_json::from_str::<RecordStartOptions>(&body) {
                Ok(opts) => match ctrl.start_recording(opts) {
                    Ok(st) => json_response(200, serde_json::to_string(&st).unwrap()),
                    Err(e) => json_response(400, serde_json::json!({"error": e}).to_string()),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string()),
            },
            (Method::Post, "/api/record/stop") => match ctrl.stop_recording() {
                Ok(vid) => json_response(200, serde_json::to_string(&vid).unwrap()),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string()),
            },
            (Method::Post, "/api/record/pause") => match ctrl.toggle_pause() {
                Ok(st) => json_response(200, serde_json::to_string(&st).unwrap()),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string()),
            },
            (Method::Post, "/api/export/png") => match serde_json::from_str::<SavePngPayload>(&body) {
                Ok(payload) => match decode_png_data_url(&payload.data_url) {
                    Ok(bytes) => {
                        if payload.copy.unwrap_or(false) {
                            let _ = copy_png_bytes_to_clipboard(&bytes);
                        }
                        let name = payload
                            .filename
                            .unwrap_or_else(|| format!("reaper-shot-{}.png", std::time::UNIX_EPOCH.elapsed().map(|d| d.as_secs()).unwrap_or(0)));
                        let out = exports_dir().join(name);
                        let _ = fs::write(&out, &bytes);
                        json_response(200, serde_json::json!({"path": out.to_string_lossy(), "copied": payload.copy.unwrap_or(false)}).to_string())
                    }
                    Err(e) => json_response(400, serde_json::json!({"error": e}).to_string()),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string()),
            },
            (Method::Post, "/api/export/video") => match serde_json::from_str::<ExportPayload>(&body) {
                Ok(payload) => match load_project(&projects_dir(), &payload.project_id) {
                    Ok(ReaperProject::Video(v)) => match export_video(&v, &payload.options) {
                        Ok(res) => json_response(200, serde_json::to_string(&res).unwrap()),
                        Err(e) => json_response(500, serde_json::json!({"error": e}).to_string()),
                    },
                    _ => json_response(404, serde_json::json!({"error": "video project not found"}).to_string()),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string()),
            },
            _ => json_response(404, serde_json::json!({"error": "not found"}).to_string()),
        };
        let _ = req.respond(resp);
    }
}
