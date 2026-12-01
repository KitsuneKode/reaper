use base64::Engine;
use reaper_core::capture::{
    copy_png_bytes_to_clipboard, RecordStartOptions, RecorderController, ReplayOptions,
    ScreenshotOptions,
};
use reaper_core::export::{export_video, ExportOptions};
use reaper_core::project::{
    data_dir, delete_project, exports_dir, list_projects_full, load_project, media_dir,
    projects_dir, sanitize_filename, save_project, validate_project_id, ReaperProject,
};
use serde::Deserialize;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::Arc;
use tiny_http::{Header, Method, Request, Response, Server};

#[derive(Deserialize)]
struct SavePngPayload {
    data_url: String,
    filename: Option<String>,
    copy: Option<bool>,
}

#[derive(Deserialize)]
struct SaveWebcamPayload {
    project_id: String,
    data_url: String,
}

#[derive(Deserialize)]
struct ExportPayload {
    project_id: String,
    options: ExportOptions,
}

#[derive(Deserialize)]
struct ClickPayload {
    #[serde(default)]
    button: Option<String>,
}

const ALLOWED_ORIGINS: &[&str] = &[
    "http://127.0.0.1:1420",
    "http://localhost:1420",
    "tauri://localhost",
    "http://tauri.localhost",
];

fn allowed_origin(req: &Request) -> Option<String> {
    for h in req.headers() {
        if h.field.equiv("Origin") {
            let val = h.value.as_str();
            if ALLOWED_ORIGINS.contains(&val) {
                return Some(val.to_string());
            }
            return None;
        }
    }
    None
}

fn add_cors_headers<R: Read>(resp: &mut Response<R>, origin: Option<&str>) {
    if let Some(orig) = origin {
        if let Ok(h) = Header::from_bytes(&b"Access-Control-Allow-Origin"[..], orig.as_bytes()) {
            resp.add_header(h);
        }
        if let Ok(h) = Header::from_bytes(&b"Vary"[..], &b"Origin"[..]) {
            resp.add_header(h);
        }
    }
    if let Ok(h) = Header::from_bytes(
        &b"Access-Control-Allow-Headers"[..],
        &b"Content-Type, X-Reaper-Token, Range"[..],
    ) {
        resp.add_header(h);
    }
    if let Ok(h) = Header::from_bytes(
        &b"Access-Control-Allow-Methods"[..],
        &b"GET, POST, DELETE, OPTIONS"[..],
    ) {
        resp.add_header(h);
    }
    if let Ok(h) = Header::from_bytes(
        &b"Access-Control-Expose-Headers"[..],
        &b"Content-Range, Accept-Ranges, Content-Length"[..],
    ) {
        resp.add_header(h);
    }
}

fn json_response(status: u16, body: String, origin: Option<&str>) -> Response<std::io::Cursor<Vec<u8>>> {
    let mut resp = Response::from_string(body).with_status_code(status);
    if let Ok(h) = Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]) {
        resp.add_header(h);
    }
    add_cors_headers(&mut resp, origin);
    resp
}

fn decode_data_url(raw: &str) -> Result<Vec<u8>, String> {
    let b64 = raw.split_once(',').map(|(_, b)| b).unwrap_or(raw);
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("invalid base64 payload: {e}"))
}

fn generate_token() -> String {
    if let Ok(env_tok) = std::env::var("REAPER_BRIDGE_TOKEN") {
        let trimmed = env_tok.trim();
        if trimmed.len() >= 16 {
            return trimmed.to_string();
        }
    }
    let mut bytes = [0u8; 24];
    if let Ok(mut f) = File::open("/dev/urandom") {
        let _ = f.read_exact(&mut bytes);
    }
    let mut out = String::with_capacity(48);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn write_token_file(token: &str) -> Option<PathBuf> {
    let base = std::env::var("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| data_dir());
    let dir = base.join("reaper");
    fs::create_dir_all(&dir).ok()?;
    let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    let path = dir.join("bridge.token");
    fs::write(&path, format!("{token}\n")).ok()?;
    let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    Some(path)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn extract_query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(v);
            }
        }
    }
    None
}

fn is_authorized(req: &Request, expected_token: &str, allow_query_token: bool) -> bool {
    for h in req.headers() {
        if h.field.equiv("X-Reaper-Token") && constant_time_eq(h.value.as_str().trim(), expected_token) {
            return true;
        }
    }
    if allow_query_token {
        if let Some((_, query)) = req.url().split_once('?') {
            if let Some(tok) = extract_query_param(query, "token") {
                if constant_time_eq(tok.trim(), expected_token) {
                    return true;
                }
            }
        }
    }
    false
}

fn has_json_content_type(req: &Request) -> bool {
    for h in req.headers() {
        if h.field.equiv("Content-Type") {
            return h.value.as_str().to_ascii_lowercase().starts_with("application/json");
        }
    }
    false
}

fn serve_media(req: Request, raw_name: &str, origin: Option<&str>) {
    let clean = match sanitize_filename(raw_name) {
        Ok(n) => n,
        Err(e) => {
            let _ = req.respond(json_response(400, serde_json::json!({"error": e}).to_string(), origin));
            return;
        }
    };
    let path = media_dir().join(&clean);
    let Ok(mut file) = File::open(&path) else {
        let _ = req.respond(json_response(404, serde_json::json!({"error": "media not found"}).to_string(), origin));
        return;
    };
    let total_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let mime = if clean.ends_with(".mp4") {
        "video/mp4"
    } else if clean.ends_with(".webm") {
        "video/webm"
    } else if clean.ends_with(".png") {
        "image/png"
    } else if clean.ends_with(".jpg") || clean.ends_with(".jpeg") {
        "image/jpeg"
    } else {
        "application/octet-stream"
    };

    let range_hdr = req
        .headers()
        .iter()
        .find(|h| h.field.equiv("Range"))
        .map(|h| h.value.as_str().to_string());

    if let Some(range_val) = range_hdr.and_then(|v| v.strip_prefix("bytes=").map(str::to_string)) {
        if let Some((start_s, end_s)) = range_val.split_once('-') {
            let start = start_s.trim().parse::<u64>().unwrap_or(0);
            let end = end_s
                .trim()
                .parse::<u64>()
                .unwrap_or_else(|_| total_len.saturating_sub(1))
                .min(total_len.saturating_sub(1));
            if start <= end && total_len > 0 {
                let chunk_len = (end - start + 1).min(4 * 1024 * 1024);
                let actual_end = start + chunk_len - 1;
                let mut buf = vec![0u8; chunk_len as usize];
                if file.seek(SeekFrom::Start(start)).is_ok() && file.read_exact(&mut buf).is_ok() {
                    let mut resp = Response::from_data(buf).with_status_code(206);
                    let _ = resp.add_header(Header::from_bytes(&b"Content-Type"[..], mime.as_bytes()).unwrap());
                    let _ = resp.add_header(Header::from_bytes(&b"Accept-Ranges"[..], &b"bytes"[..]).unwrap());
                    let cr = format!("bytes {start}-{actual_end}/{total_len}");
                    let _ = resp.add_header(Header::from_bytes(&b"Content-Range"[..], cr.as_bytes()).unwrap());
                    add_cors_headers(&mut resp, origin);
                    let _ = req.respond(resp);
                    return;
                }
            }
        }
    }

    let mut resp = Response::from_file(file).with_status_code(200);
    let _ = resp.add_header(Header::from_bytes(&b"Content-Type"[..], mime.as_bytes()).unwrap());
    let _ = resp.add_header(Header::from_bytes(&b"Accept-Ranges"[..], &b"bytes"[..]).unwrap());
    add_cors_headers(&mut resp, origin);
    let _ = req.respond(resp);
}

fn handle_request(mut req: Request, ctrl: Arc<RecorderController>, token: Arc<String>) {
    let origin = allowed_origin(&req);
    let origin_ref = origin.as_deref();

    if *req.method() == Method::Options {
        let _ = req.respond(json_response(204, String::new(), origin_ref));
        return;
    }

    let full_url = req.url().to_string();
    let path = full_url.split('?').next().unwrap_or(full_url.as_str()).to_string();
    let method = req.method().clone();

    let is_media_get = method == Method::Get && path.starts_with("/api/media/");
    if !is_authorized(&req, &token, is_media_get) {
        let _ = req.respond(json_response(
            401,
            serde_json::json!({"error": "missing or invalid X-Reaper-Token"}).to_string(),
            origin_ref,
        ));
        return;
    }

    if is_media_get {
        let name = path.trim_start_matches("/api/media/");
        serve_media(req, name, origin_ref);
        return;
    }

    if method == Method::Post && !has_json_content_type(&req) {
        let _ = req.respond(json_response(
            415,
            serde_json::json!({"error": "Content-Type must be application/json"}).to_string(),
            origin_ref,
        ));
        return;
    }

    let mut body = String::new();
    let _ = req.as_reader().read_to_string(&mut body);

    let resp = match (method, path.as_str()) {
        (Method::Get, "/api/capabilities") => {
            json_response(200, serde_json::to_string(&ctrl.capabilities()).unwrap(), origin_ref)
        }
        (Method::Get, "/api/windows") => {
            json_response(200, serde_json::to_string(&ctrl.windows()).unwrap(), origin_ref)
        }
        (Method::Get, "/api/status") => {
            json_response(200, serde_json::to_string(&ctrl.status()).unwrap(), origin_ref)
        }
        (Method::Get, "/api/projects") => {
            json_response(200, serde_json::to_string(&list_projects_full(&projects_dir())).unwrap(), origin_ref)
        }
        (Method::Get, p) if p.starts_with("/api/projects/") => {
            let id = p.trim_start_matches("/api/projects/");
            match load_project(&projects_dir(), id) {
                Ok(proj) => json_response(200, serde_json::to_string(&proj).unwrap(), origin_ref),
                Err(e) => json_response(404, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Post, "/api/projects") => match serde_json::from_str::<ReaperProject>(&body) {
            Ok(proj) => match save_project(&projects_dir(), &proj) {
                Ok(_) => json_response(200, serde_json::to_string(&proj).unwrap(), origin_ref),
                Err(e) => json_response(500, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Delete, p) if p.starts_with("/api/projects/") => {
            let id = p.trim_start_matches("/api/projects/");
            match delete_project(&projects_dir(), id) {
                Ok(_) => json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Post, "/api/screenshot") => match serde_json::from_str::<ScreenshotOptions>(&body) {
            Ok(opts) => match ctrl.take_screenshot(opts) {
                Ok(shot) => json_response(200, serde_json::to_string(&shot).unwrap(), origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/start") => match serde_json::from_str::<RecordStartOptions>(&body) {
            Ok(opts) => match ctrl.start_recording(opts) {
                Ok(st) => json_response(200, serde_json::to_string(&st).unwrap(), origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/stop") => match ctrl.stop_recording() {
            Ok(vid) => json_response(200, serde_json::to_string(&vid).unwrap(), origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/pause") => match ctrl.toggle_pause() {
            Ok(st) => json_response(200, serde_json::to_string(&st).unwrap(), origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/click") => {
            let button = serde_json::from_str::<ClickPayload>(&body).ok().and_then(|p| p.button);
            match ctrl.record_click(button) {
                Ok(_) => json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            }
        }
        (Method::Post, "/api/replay/start") => match serde_json::from_str::<ReplayOptions>(&body) {
            Ok(opts) => match ctrl.start_replay(opts) {
                Ok(st) => json_response(200, serde_json::to_string(&st).unwrap(), origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/replay/save") => match ctrl.save_replay() {
            Ok(dir) => json_response(200, serde_json::json!({"ok": true, "dir": dir}).to_string(), origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/replay/stop") => match ctrl.stop_replay() {
            Ok(st) => json_response(200, serde_json::to_string(&st).unwrap(), origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/media/webcam") => match serde_json::from_str::<SaveWebcamPayload>(&body) {
            Ok(payload) => match validate_project_id(&payload.project_id) {
                Ok(safe_id) => match decode_data_url(&payload.data_url) {
                    Ok(bytes) => {
                        let out = media_dir().join(format!("{safe_id}.webcam.webm"));
                        match fs::write(&out, &bytes) {
                            Ok(_) => json_response(
                                200,
                                serde_json::json!({"webcam_path": out.to_string_lossy()}).to_string(),
                                origin_ref,
                            ),
                            Err(e) => json_response(500, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
                        }
                    }
                    Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/export/png") => match serde_json::from_str::<SavePngPayload>(&body) {
            Ok(payload) => {
                let raw_name = payload.filename.unwrap_or_else(|| {
                    format!(
                        "reaper-shot-{}.png",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_secs())
                            .unwrap_or(0)
                    )
                });
                match sanitize_filename(&raw_name) {
                    Ok(safe_name) => match decode_data_url(&payload.data_url) {
                        Ok(bytes) => {
                            let copied = if payload.copy.unwrap_or(false) {
                                copy_png_bytes_to_clipboard(&bytes).is_ok()
                            } else {
                                false
                            };
                            let out = exports_dir().join(safe_name);
                            match fs::write(&out, &bytes) {
                                Ok(_) => json_response(
                                    200,
                                    serde_json::json!({"path": out.to_string_lossy(), "copied": copied}).to_string(),
                                    origin_ref,
                                ),
                                Err(e) => json_response(500, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
                            }
                        }
                        Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
                    },
                    Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
                }
            }
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/export/video") => match serde_json::from_str::<ExportPayload>(&body) {
            Ok(payload) => match load_project(&projects_dir(), &payload.project_id) {
                Ok(ReaperProject::Video(v)) => match export_video(&v, &payload.options) {
                    Ok(res) => json_response(200, serde_json::to_string(&res).unwrap(), origin_ref),
                    Err(e) => json_response(500, serde_json::json!({"error": e}).to_string(), origin_ref),
                },
                _ => json_response(404, serde_json::json!({"error": "video project not found"}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        _ => json_response(404, serde_json::json!({"error": "not found"}).to_string(), origin_ref),
    };
    let _ = req.respond(resp);
}

fn main() {
    let port: u16 = std::env::var("REAPER_BRIDGE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(1421);
    let addr = format!("127.0.0.1:{port}");
    let token = Arc::new(generate_token());
    let token_path = write_token_file(&token);
    let server = Server::http(&addr).expect("bind reaper-bridge");
    eprintln!(
        "reaper-bridge listening on http://{addr} (token: {})",
        token_path
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "env".into())
    );
    let ctrl = Arc::new(RecorderController::new());

    for req in server.incoming_requests() {
        let ctrl_c = Arc::clone(&ctrl);
        let tok_c = Arc::clone(&token);
        std::thread::spawn(move || handle_request(req, ctrl_c, tok_c));
    }
}
