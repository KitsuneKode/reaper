use base64::Engine;
use reaper_core::ai_cut::{
    analyze_video_project, apply_agent_patch, AgentVideoPatch, AnalyzeOptions,
};
use reaper_core::cameras::list_cameras;
use reaper_core::capture::{
    copy_png_bytes_to_clipboard, RecordStartOptions, RecorderController, ReplayOptions,
    ScreenshotOptions,
};
use reaper_core::export::{export_video, ExportOptions, ExportPreset};
use reaper_core::project::{
    data_dir, delete_project, exports_dir, list_projects_full, load_project,
    load_project_telemetry, media_dir, new_id, now_iso, projects_dir, sanitize_filename,
    save_project, save_project_cas, screenshots_dir, validate_project_id, BackdropConfig,
    ChapterMarker, FrameStyle, ReaperProject, SaveError, VideoProject, VideoTrimRange,
    WebcamConfig,
};
use reaper_core::telemetry::ZoomKeyframe;
use serde::Deserialize;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tiny_http::{Header, Method, Request, Response, Server};

const WORKER_COUNT: usize = 8;
const CODE_TTL_SECS: u64 = 30;
const MAX_PENDING_CODES: usize = 32;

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
    #[serde(default)]
    expected_revision: Option<u64>,
}

#[derive(Deserialize)]
struct ClickPayload {
    #[serde(default)]
    button: Option<String>,
}

#[derive(Deserialize)]
struct ExchangeCodePayload {
    code: String,
}

#[derive(Deserialize)]
struct AgentComposePayload {
    title: String,
    video_path: String,
    #[serde(default)]
    width: Option<u32>,
    #[serde(default)]
    height: Option<u32>,
    #[serde(default)]
    fps: Option<u32>,
    #[serde(default)]
    duration_ms: Option<u64>,
    #[serde(default)]
    auto_cut: bool,
    #[serde(default)]
    transition: Option<String>,
    #[serde(default)]
    speed: Option<f64>,
    #[serde(default)]
    backdrop: Option<BackdropConfig>,
    #[serde(default)]
    frame: Option<FrameStyle>,
    #[serde(default)]
    webcam: Option<WebcamConfig>,
    #[serde(default)]
    zooms: Vec<ZoomKeyframe>,
    #[serde(default)]
    chapters: Vec<ChapterMarker>,
    #[serde(default)]
    export_preset: Option<ExportPreset>,
    #[serde(default)]
    output_name: Option<String>,
}

#[derive(Deserialize)]
struct OcrPayload {
    image_path: String,
    #[serde(default)]
    copy: Option<bool>,
}

#[derive(Deserialize)]
struct CopyPathPayload {
    image_path: String,
}

#[derive(Deserialize)]
struct StudioOpenPayload {
    #[serde(default)]
    project_id: Option<String>,
}

#[derive(Deserialize)]
struct RevealPayload {
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    folder: Option<String>,
}

fn resolve_reveal_dir_in(
    raw_path: &str,
    allowed_roots: &[PathBuf],
) -> Result<PathBuf, (u16, &'static str)> {
    let canon_roots: Vec<PathBuf> = allowed_roots
        .iter()
        .filter_map(|r| r.canonicalize().ok())
        .collect();
    let target = std::path::Path::new(raw_path);
    let candidate = match target.canonicalize() {
        Ok(p) => p,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let mut ancestor = target.parent();
            let mut found = None;
            while let Some(dir) = ancestor {
                if let Ok(canon) = dir.canonicalize() {
                    found = Some(canon);
                    break;
                }
                ancestor = dir.parent();
            }
            let Some(canon_parent) = found else {
                return Err((404, "path not found"));
            };
            if canon_roots
                .iter()
                .any(|root| canon_parent.starts_with(root))
                && canon_parent.is_dir()
            {
                return Ok(canon_parent);
            }
            return Err((404, "path not found"));
        }
        Err(_) => return Err((400, "path outside allowed Reaper folders")),
    };
    if !canon_roots.iter().any(|root| candidate.starts_with(root)) {
        return Err((400, "path outside allowed Reaper folders"));
    }
    if candidate.is_dir() {
        Ok(candidate)
    } else {
        candidate
            .parent()
            .map(std::path::Path::to_path_buf)
            .ok_or((400, "path outside allowed Reaper folders"))
    }
}

fn spawn_reveal_file_manager(dir: &std::path::Path) -> Result<(), String> {
    let scoped = std::process::Command::new("systemd-run")
        .args([
            "--user",
            "--scope",
            "--collect",
            "--quiet",
            "--",
            "xdg-open",
        ])
        .arg(dir)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
    let child = match scoped {
        Ok(c) => c,
        Err(_) => std::process::Command::new("xdg-open")
            .arg(dir)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|e| format!("failed to open file manager: {e}"))?,
    };
    let mut child = child;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

fn write_unique_png(
    dir: &std::path::Path,
    safe_name: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    use std::io::Write;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("invalid PNG image data".into());
    }
    let stem = safe_name.strip_suffix(".png").unwrap_or(safe_name);
    let _ = fs::create_dir_all(dir);
    for idx in 1..=999u32 {
        let candidate_name = if idx == 1 {
            format!("{stem}.png")
        } else {
            format!("{stem}-{idx}.png")
        };
        let out = dir.join(candidate_name);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&out)
        {
            Ok(mut f) => {
                f.write_all(bytes).map_err(|e| e.to_string())?;
                return Ok(out);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("could not allocate unique screenshot filename".into())
}

#[derive(Default)]
struct OpenState {
    seq: u64,
    project_id: Option<String>,
}

struct BridgeState {
    ctrl: RecorderController,
    port: u16,
    api_token: String,
    session_secret: String,
    pending_codes: Mutex<HashMap<String, Instant>>,
    last_activity_secs: AtomicU64,
    catalog_seq: AtomicU64,
    open_state: Mutex<OpenState>,
}

impl BridgeState {
    fn touch(&self) {
        self.last_activity_secs
            .store(epoch_secs(), Ordering::Relaxed);
    }

    fn bump_catalog(&self) {
        self.catalog_seq.fetch_add(1, Ordering::Relaxed);
    }

    fn request_open_project(&self, project_id: Option<String>) {
        if let Some(pid) = project_id.filter(|s| !s.is_empty()) {
            let mut guard = self
                .open_state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            guard.project_id = Some(pid);
            guard.seq = guard.seq.saturating_add(1);
        }
        self.bump_catalog();
    }

    fn snapshot_sync(&self) -> (u64, u64, Option<String>) {
        let guard = self
            .open_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        (
            self.catalog_seq.load(Ordering::Relaxed),
            guard.seq,
            guard.project_id.clone(),
        )
    }

    fn mint_one_time_code(&self) -> Result<String, String> {
        let code = random_hex(24)?;
        let now = Instant::now();
        let mut guard = self
            .pending_codes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.retain(|_, exp| *exp > now);
        if guard.len() >= MAX_PENDING_CODES {
            guard.clear();
        }
        guard.insert(code.clone(), now + Duration::from_secs(CODE_TTL_SECS));
        Ok(code)
    }

    fn consume_one_time_code(&self, candidate: &str) -> bool {
        let now = Instant::now();
        let mut guard = self
            .pending_codes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.retain(|_, exp| *exp > now);
        let matched = guard
            .keys()
            .find(|k| constant_time_eq(k, candidate.trim()))
            .cloned();
        if let Some(key) = matched {
            guard.remove(&key);
            true
        } else {
            false
        }
    }
}

fn epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn random_hex(byte_len: usize) -> Result<String, String> {
    let mut bytes = vec![0u8; byte_len];
    let mut f =
        File::open("/dev/urandom").map_err(|e| format!("failed to open /dev/urandom: {e}"))?;
    f.read_exact(&mut bytes)
        .map_err(|e| format!("failed to read entropy from /dev/urandom: {e}"))?;
    let mut out = String::with_capacity(byte_len * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    Ok(out)
}

fn generate_token() -> Result<String, String> {
    if let Ok(env_tok) = std::env::var("REAPER_BRIDGE_TOKEN") {
        let trimmed = env_tok.trim();
        if trimmed.len() >= 16 {
            return Ok(trimmed.to_string());
        }
    }
    random_hex(24)
}

fn runtime_dir() -> PathBuf {
    let base = std::env::var("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| data_dir());
    let dir = base.join("reaper");
    let _ = fs::create_dir_all(&dir);
    let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    dir
}

fn acquire_single_instance_lock(port: u16) -> Result<File, String> {
    let lock_path = runtime_dir().join(format!("bridge-{port}.lock"));
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .truncate(false)
        .open(&lock_path)
        .map_err(|e| format!("failed to open lock file {}: {e}", lock_path.display()))?;
    let _ = fs::set_permissions(&lock_path, fs::Permissions::from_mode(0o600));
    file.try_lock()
        .map_err(|e| format!("another reaper-bridge already owns port {port}: {e}"))?;
    Ok(file)
}

fn write_token_file(token: &str) -> Option<PathBuf> {
    let dir = runtime_dir();
    let path = dir.join("bridge.token");
    let tmp = dir.join(format!(".bridge.token.{}.tmp", std::process::id()));
    fs::write(&tmp, format!("{token}\n")).ok()?;
    let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    fs::rename(&tmp, &path).ok()?;
    Some(path)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.bytes()
        .zip(b.bytes())
        .fold(0u8, |acc, (x, y)| acc | (x ^ y))
        == 0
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

fn extract_cookie<'a>(cookie_header: &'a str, key: &str) -> Option<&'a str> {
    for part in cookie_header.split(';') {
        if let Some((k, v)) = part.trim().split_once('=') {
            if k.trim() == key {
                return Some(v.trim());
            }
        }
    }
    None
}

fn is_valid_host(host: &str, port: u16) -> bool {
    let h = host.trim().to_ascii_lowercase();
    h == format!("127.0.0.1:{port}")
        || h == format!("localhost:{port}")
        || (port == 80 && (h == "127.0.0.1" || h == "localhost"))
}

fn allow_dev_origin() -> bool {
    cfg!(debug_assertions)
        || std::env::var("REAPER_ALLOW_DEV_ORIGIN")
            .ok()
            .is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"))
}

fn is_dev_origin(origin: &str) -> bool {
    origin == "http://127.0.0.1:1420" || origin == "http://localhost:1420"
}

fn is_allowed_origin(origin: &str, port: u16) -> bool {
    let o = origin.trim();
    o == format!("http://127.0.0.1:{port}")
        || o == format!("http://localhost:{port}")
        || (allow_dev_origin() && is_dev_origin(o))
}

fn validate_browser_csrf(
    origin: Option<&str>,
    sec_fetch_site: Option<&str>,
    port: u16,
) -> Result<(), &'static str> {
    if let Some(orig) = origin {
        if !is_allowed_origin(orig, port) {
            return Err("disallowed Origin header");
        }
    }
    if let Some(site) = sec_fetch_site {
        let s = site.trim().to_ascii_lowercase();
        let dev_allowed = allow_dev_origin() && origin.is_some_and(is_dev_origin);
        if s != "same-origin" && s != "none" && !(s == "same-site" && dev_allowed) {
            return Err("disallowed Sec-Fetch-Site header");
        }
    }
    Ok(())
}

fn mime_for_asset(name: &str) -> &'static str {
    if name.ends_with(".js") || name.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if name.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if name.ends_with(".svg") {
        "image/svg+xml"
    } else if name.ends_with(".png") {
        "image/png"
    } else if name.ends_with(".woff2") {
        "font/woff2"
    } else if name.ends_with(".woff") {
        "font/woff"
    } else if name.ends_with(".wasm") {
        "application/wasm"
    } else if name.ends_with(".json") {
        "application/json; charset=utf-8"
    } else {
        "application/octet-stream"
    }
}

fn add_header_str<R: Read>(resp: &mut Response<R>, name: &[u8], val: &[u8]) {
    if let Ok(h) = Header::from_bytes(name, val) {
        resp.add_header(h);
    }
}

fn add_cors_headers<R: Read>(resp: &mut Response<R>, origin: Option<&str>) {
    if let Some(orig) = origin {
        add_header_str(resp, b"Access-Control-Allow-Origin", orig.as_bytes());
        add_header_str(resp, b"Access-Control-Allow-Credentials", b"true");
        add_header_str(resp, b"Vary", b"Origin");
    }
    add_header_str(
        resp,
        b"Access-Control-Allow-Headers",
        b"Content-Type, X-Reaper-Token, Range, If-Match",
    );
    add_header_str(
        resp,
        b"Access-Control-Allow-Methods",
        b"GET, POST, PUT, DELETE, OPTIONS",
    );
    add_header_str(
        resp,
        b"Access-Control-Expose-Headers",
        b"Content-Range, Accept-Ranges, Content-Length, ETag",
    );
}

fn json_response(
    status: u16,
    body: String,
    origin: Option<&str>,
) -> Response<std::io::Cursor<Vec<u8>>> {
    let mut resp = Response::from_string(body).with_status_code(status);
    add_header_str(&mut resp, b"Content-Type", b"application/json");
    add_header_str(&mut resp, b"X-Content-Type-Options", b"nosniff");
    add_cors_headers(&mut resp, origin);
    resp
}

fn json_ok<T: serde::Serialize>(
    value: &T,
    origin: Option<&str>,
) -> Response<std::io::Cursor<Vec<u8>>> {
    match serde_json::to_string(value) {
        Ok(body) => json_response(200, body, origin),
        Err(e) => json_response(
            500,
            serde_json::json!({"error": format!("serialization failed: {e}")}).to_string(),
            origin,
        ),
    }
}

fn resolve_dist_dir() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("REAPER_DIST_DIR") {
        let p = PathBuf::from(custom);
        if p.join("index.html").exists() {
            return Some(p);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().skip(1).take(4) {
            for rel in ["dist", "share/reaper/dist"] {
                let cand = ancestor.join(rel);
                if cand.join("index.html").exists() {
                    return Some(cand);
                }
            }
        }
    }
    let cwd = std::env::current_dir().ok()?.join("dist");
    if cwd.join("index.html").exists() {
        Some(cwd)
    } else {
        None
    }
}

fn serve_static(req: Request, path: &str, origin: Option<&str>, head_only: bool) {
    let Some(dist) = resolve_dist_dir() else {
        let _ = req.respond(json_response(
            404,
            serde_json::json!({"error": "Studio UI dist/ not built (run bun run build)"})
                .to_string(),
            origin,
        ));
        return;
    };
    let (file_path, mime) = if path == "/" || path == "/index.html" {
        (dist.join("index.html"), "text/html; charset=utf-8")
    } else if path == "/favicon.svg" {
        (dist.join("favicon.svg"), "image/svg+xml")
    } else if let Some(asset_name) = path.strip_prefix("/assets/") {
        let Ok(clean) = sanitize_filename(asset_name) else {
            let _ = req.respond(json_response(
                400,
                serde_json::json!({"error": "invalid asset"}).to_string(),
                origin,
            ));
            return;
        };
        let m = mime_for_asset(&clean);
        (dist.join("assets").join(clean), m)
    } else {
        let _ = req.respond(json_response(
            404,
            serde_json::json!({"error": "not found"}).to_string(),
            origin,
        ));
        return;
    };

    let mut resp = if head_only {
        let Ok(meta) = fs::metadata(&file_path) else {
            let _ = req.respond(json_response(
                404,
                serde_json::json!({"error": "asset not found"}).to_string(),
                origin,
            ));
            return;
        };
        let len_str = meta.len().to_string();
        let mut r = Response::from_data(Vec::<u8>::new())
            .with_status_code(200)
            .with_chunked_threshold(usize::MAX);
        add_header_str(&mut r, b"Content-Length", len_str.as_bytes());
        r
    } else {
        let Ok(bytes) = fs::read(&file_path) else {
            let _ = req.respond(json_response(
                404,
                serde_json::json!({"error": "asset not found"}).to_string(),
                origin,
            ));
            return;
        };
        Response::from_data(bytes)
            .with_status_code(200)
            .with_chunked_threshold(usize::MAX)
    };
    add_header_str(&mut resp, b"Content-Type", mime.as_bytes());
    add_header_str(&mut resp, b"X-Content-Type-Options", b"nosniff");
    let _ = req.respond(resp);
}

fn decode_data_url(raw: &str) -> Result<Vec<u8>, String> {
    let b64 = raw.split_once(',').map_or(raw, |(_, b)| b);
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("invalid base64 payload: {e}"))
}

fn header_value<'a>(req: &'a Request, name: &'static str) -> Option<&'a str> {
    req.headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.as_str())
}

fn is_authorized(req: &Request, state: &BridgeState, allow_query_token: bool) -> bool {
    if let Some(tok) = header_value(req, "X-Reaper-Token") {
        if constant_time_eq(tok.trim(), &state.api_token) {
            return true;
        }
    }
    if let Some(cookie_hdr) = header_value(req, "Cookie") {
        if let Some(sess) = extract_cookie(cookie_hdr, "reaper_session") {
            if constant_time_eq(sess, &state.session_secret) {
                return true;
            }
        }
    }
    if allow_query_token {
        if let Some((_, query)) = req.url().split_once('?') {
            if let Some(tok) = extract_query_param(query, "token") {
                if constant_time_eq(tok.trim(), &state.api_token) {
                    return true;
                }
            }
        }
    }
    false
}

fn has_json_content_type(req: &Request) -> bool {
    header_value(req, "Content-Type")
        .is_some_and(|v| v.to_ascii_lowercase().starts_with("application/json"))
}

fn parse_if_match(req: &Request) -> Option<u64> {
    let raw = header_value(req, "If-Match")?;
    let trimmed = raw
        .trim()
        .trim_matches('"')
        .trim_start_matches("W/")
        .trim_matches('"');
    trimmed.parse::<u64>().ok()
}

fn serve_media(req: Request, raw_name: &str, origin: Option<&str>) {
    let clean = match sanitize_filename(raw_name) {
        Ok(n) => n,
        Err(e) => {
            let _ = req.respond(json_response(
                400,
                serde_json::json!({"error": e}).to_string(),
                origin,
            ));
            return;
        }
    };
    let path = media_dir().join(&clean);
    let Ok(mut file) = File::open(&path) else {
        let _ = req.respond(json_response(
            404,
            serde_json::json!({"error": "media not found"}).to_string(),
            origin,
        ));
        return;
    };
    let total_len = file.metadata().map_or(0, |m| m.len());
    let mime = if clean.ends_with(".mp4") {
        "video/mp4"
    } else if clean.ends_with(".mkv") {
        "video/x-matroska"
    } else if clean.ends_with(".webm") {
        "video/webm"
    } else if clean.ends_with(".png") {
        "image/png"
    } else if clean.ends_with(".jpg") || clean.ends_with(".jpeg") {
        "image/jpeg"
    } else if clean.ends_with(".opus") {
        "audio/ogg"
    } else {
        "application/octet-stream"
    };

    let range_hdr = header_value(&req, "Range").map(str::to_string);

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
                    add_header_str(&mut resp, b"Content-Type", mime.as_bytes());
                    add_header_str(&mut resp, b"Accept-Ranges", b"bytes");
                    let cr = format!("bytes {start}-{actual_end}/{total_len}");
                    add_header_str(&mut resp, b"Content-Range", cr.as_bytes());
                    add_cors_headers(&mut resp, origin);
                    let _ = req.respond(resp);
                    return;
                }
            }
        }
    }

    let mut resp = Response::from_file(file).with_status_code(200);
    add_header_str(&mut resp, b"Content-Type", mime.as_bytes());
    add_header_str(&mut resp, b"Accept-Ranges", b"bytes");
    add_cors_headers(&mut resp, origin);
    let _ = req.respond(resp);
}

fn handle_request(mut req: Request, state: Arc<BridgeState>) {
    state.touch();

    if let Some(host) = header_value(&req, "Host") {
        if !is_valid_host(host, state.port) {
            let _ = req.respond(json_response(
                403,
                serde_json::json!({"error": "disallowed Host header"}).to_string(),
                None,
            ));
            return;
        }
    }

    let raw_origin = header_value(&req, "Origin").map(str::to_string);
    let origin = raw_origin
        .as_deref()
        .filter(|o| is_allowed_origin(o, state.port))
        .map(str::to_string);
    let origin_ref = origin.as_deref();

    if *req.method() == Method::Options {
        let _ = req.respond(json_response(204, String::new(), origin_ref));
        return;
    }

    let full_url = req.url().to_string();
    let (path_str, query_opt) = match full_url.split_once('?') {
        Some((p, q)) => (p.to_string(), Some(q.to_string())),
        None => (full_url.clone(), None),
    };
    let method = req.method().clone();

    if method == Method::Get && path_str == "/api/version" {
        let resp = json_response(
            200,
            serde_json::json!({
                "version": env!("CARGO_PKG_VERSION"),
                "pid": std::process::id(),
                "port": state.port,
            })
            .to_string(),
            origin_ref,
        );
        let _ = req.respond(resp);
        return;
    }

    // One-time browser bootstrap code: GET /?code=...[&project=...] -> Set-Cookie HttpOnly + 303 redirect
    if method == Method::Get && (path_str == "/" || path_str == "/index.html") {
        if let Some(code) = query_opt
            .as_deref()
            .and_then(|q| extract_query_param(q, "code"))
        {
            if state.consume_one_time_code(code) {
                let mut resp = Response::from_string(String::new()).with_status_code(303);
                let cookie = format!(
                    "reaper_session={}; HttpOnly; SameSite=Strict; Path=/",
                    state.session_secret
                );
                let redirect_target = query_opt
                    .as_deref()
                    .and_then(|q| extract_query_param(q, "project"))
                    .and_then(|raw| validate_project_id(raw).ok())
                    .map(|safe_id| format!("/?project={safe_id}"))
                    .unwrap_or_else(|| "/".to_string());
                add_header_str(&mut resp, b"Set-Cookie", cookie.as_bytes());
                add_header_str(&mut resp, b"Location", redirect_target.as_bytes());
                add_header_str(&mut resp, b"Cache-Control", b"no-store");
                let _ = req.respond(resp);
                return;
            }
            let _ = req.respond(json_response(
                401,
                serde_json::json!({"error": "invalid or expired sign-in code"}).to_string(),
                origin_ref,
            ));
            return;
        }
    }

    if matches!(method, Method::Get | Method::Head) && !path_str.starts_with("/api/") {
        serve_static(req, &path_str, origin_ref, method == Method::Head);
        return;
    }

    let is_mutating = matches!(method, Method::Post | Method::Put | Method::Delete);
    if is_mutating {
        let sec_fetch = header_value(&req, "Sec-Fetch-Site");
        if let Err(msg) = validate_browser_csrf(raw_origin.as_deref(), sec_fetch, state.port) {
            let _ = req.respond(json_response(
                403,
                serde_json::json!({"error": msg}).to_string(),
                origin_ref,
            ));
            return;
        }
    }

    // Exchange endpoint does not require an existing cookie, only a valid one-time code.
    if method == Method::Post && path_str == "/api/auth/exchange" {
        if !has_json_content_type(&req) {
            let _ = req.respond(json_response(
                415,
                serde_json::json!({"error": "Content-Type must be application/json"}).to_string(),
                origin_ref,
            ));
            return;
        }
        let mut buf = Vec::new();
        if req.as_reader().take(4096).read_to_end(&mut buf).is_err() {
            let _ = req.respond(json_response(
                400,
                serde_json::json!({"error": "unreadable body"}).to_string(),
                origin_ref,
            ));
            return;
        }
        let parsed = serde_json::from_slice::<ExchangeCodePayload>(&buf);
        match parsed {
            Ok(payload) if state.consume_one_time_code(&payload.code) => {
                let mut resp =
                    json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref);
                let cookie = format!(
                    "reaper_session={}; HttpOnly; SameSite=Strict; Path=/",
                    state.session_secret
                );
                add_header_str(&mut resp, b"Set-Cookie", cookie.as_bytes());
                let _ = req.respond(resp);
            }
            _ => {
                let _ = req.respond(json_response(
                    401,
                    serde_json::json!({"error": "invalid or expired code"}).to_string(),
                    origin_ref,
                ));
            }
        }
        return;
    }

    let is_media_get = method == Method::Get && path_str.starts_with("/api/media/");
    if !is_authorized(&req, &state, is_media_get) {
        let _ = req.respond(json_response(
            401,
            serde_json::json!({"error": "missing or invalid authentication"}).to_string(),
            origin_ref,
        ));
        return;
    }

    if is_media_get {
        let name = path_str.trim_start_matches("/api/media/");
        serve_media(req, name, origin_ref);
        return;
    }

    if (method == Method::Post || method == Method::Put) && !has_json_content_type(&req) {
        let _ = req.respond(json_response(
            415,
            serde_json::json!({"error": "Content-Type must be application/json"}).to_string(),
            origin_ref,
        ));
        return;
    }

    let max_body: u64 = if path_str == "/api/media/webcam" || path_str == "/api/export/png" {
        32 * 1024 * 1024
    } else {
        2 * 1024 * 1024
    };
    let mut limited = Vec::new();
    if req
        .as_reader()
        .take(max_body + 1)
        .read_to_end(&mut limited)
        .is_err()
    {
        let _ = req.respond(json_response(
            400,
            serde_json::json!({"error": "unreadable body"}).to_string(),
            origin_ref,
        ));
        return;
    }
    if (limited.len() as u64) > max_body {
        let _ = req.respond(json_response(
            413,
            serde_json::json!({"error": "request payload too large"}).to_string(),
            origin_ref,
        ));
        return;
    }
    let body = String::from_utf8_lossy(&limited).into_owned();
    let if_match = parse_if_match(&req);

    let resp = match (method, path_str.as_str()) {
        (Method::Post, "/api/auth/code") => match state.mint_one_time_code() {
            Ok(code) => json_response(
                200,
                serde_json::json!({"code": code, "expires_in": CODE_TTL_SECS}).to_string(),
                origin_ref,
            ),
            Err(e) => json_response(500, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Get, "/api/capabilities") => json_ok(&state.ctrl.capabilities(), origin_ref),
        (Method::Get, "/api/windows") => json_ok(&state.ctrl.windows(), origin_ref),
        (Method::Get, "/api/cameras") => json_ok(&list_cameras(), origin_ref),
        (Method::Get, "/api/audio") => json_ok(&state.ctrl.audio_inventory(), origin_ref),
        (Method::Get, "/api/status") => json_ok(&state.ctrl.status(), origin_ref),
        (Method::Get, "/api/projects") => json_ok(&list_projects_full(&projects_dir()), origin_ref),
        (Method::Get, p) if p.starts_with("/api/projects/") && p.ends_with("/peaks") => {
            let id = p
                .trim_start_matches("/api/projects/")
                .trim_end_matches("/peaks");
            match load_project(&projects_dir(), id) {
                Ok(ReaperProject::Video(vp)) => {
                    if let Some(raw) = vp
                        .peaks_path
                        .as_deref()
                        .and_then(|pp| fs::read_to_string(pp).ok())
                    {
                        json_response(200, raw, origin_ref)
                    } else {
                        json_response(200, "null".into(), origin_ref)
                    }
                }
                Ok(_) => json_response(200, "null".into(), origin_ref),
                Err(e) => json_response(404, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Get, p) if p.starts_with("/api/projects/") && p.ends_with("/telemetry") => {
            let id = p
                .trim_start_matches("/api/projects/")
                .trim_end_matches("/telemetry");
            match load_project_telemetry(&projects_dir(), id) {
                Ok(Some(tel)) => json_ok(&tel, origin_ref),
                Ok(None) => json_response(200, "null".into(), origin_ref),
                Err(e) => json_response(404, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Get, p) if p.starts_with("/api/projects/") => {
            let id = p.trim_start_matches("/api/projects/");
            match load_project(&projects_dir(), id) {
                Ok(proj) => {
                    let mut r = json_ok(&proj, origin_ref);
                    let etag = format!("\"{}\"", proj.revision());
                    add_header_str(&mut r, b"ETag", etag.as_bytes());
                    r
                }
                Err(e) => json_response(404, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Get, "/api/studio/sync") => {
            let (seq, open_seq, open_project) = state.snapshot_sync();
            json_response(
                200,
                serde_json::json!({
                    "seq": seq,
                    "open_seq": open_seq,
                    "open_project": open_project,
                })
                .to_string(),
                origin_ref,
            )
        }
        (Method::Post, "/api/studio/open") => {
            match serde_json::from_str::<StudioOpenPayload>(&body) {
                Ok(payload) => match payload.project_id.filter(|s| !s.is_empty()) {
                    Some(raw_id) => match validate_project_id(&raw_id) {
                        Ok(safe_id) => {
                            state.request_open_project(Some(safe_id));
                            json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref)
                        }
                        Err(e) => json_response(
                            400,
                            serde_json::json!({"error": e}).to_string(),
                            origin_ref,
                        ),
                    },
                    None => {
                        state.request_open_project(None);
                        json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref)
                    }
                },
                Err(e) => json_response(
                    400,
                    serde_json::json!({"error": format!("invalid json: {e}")}).to_string(),
                    origin_ref,
                ),
            }
        }
        (Method::Post | Method::Put, "/api/projects") => match serde_json::from_str::<ReaperProject>(&body) {
            Ok(proj) => match save_project_cas(&projects_dir(), &proj, if_match) {
                Ok(saved) => {
                    state.bump_catalog();
                    let mut r = json_ok(&saved, origin_ref);
                    let etag = format!("\"{}\"", saved.revision());
                    add_header_str(&mut r, b"ETag", etag.as_bytes());
                    r
                }
                Err(SaveError::Conflict { current }) => json_response(
                    409,
                    serde_json::json!({"error": "stale project revision", "current_revision": current}).to_string(),
                    origin_ref,
                ),
                Err(SaveError::Io(e)) => json_response(
                    500,
                    serde_json::json!({"error": e.to_string()}).to_string(),
                    origin_ref,
                ),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Delete, p) if p.starts_with("/api/projects/") => {
            let id = p.trim_start_matches("/api/projects/");
            match delete_project(&projects_dir(), id) {
                Ok(()) => {
                    state.bump_catalog();
                    json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref)
                }
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Post, "/api/screenshot") => match serde_json::from_str::<ScreenshotOptions>(&body) {
            Ok(opts) => match state.ctrl.take_screenshot(opts) {
                Ok(shot) => {
                    state.bump_catalog();
                    json_ok(&shot, origin_ref)
                }
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/start") => match serde_json::from_str::<RecordStartOptions>(&body) {
            Ok(opts) => match state.ctrl.start_recording(opts) {
                Ok(st) => json_ok(&st, origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/stop") => match state.ctrl.stop_recording() {
            Ok(vid) => {
                state.request_open_project(Some(vid.id.clone()));
                json_ok(&vid, origin_ref)
            }
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/pause") => match state.ctrl.toggle_pause() {
            Ok(st) => json_ok(&st, origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/record/click") => {
            let button = serde_json::from_str::<ClickPayload>(&body).ok().and_then(|p| p.button);
            match state.ctrl.record_click(button) {
                Ok(()) => json_response(200, serde_json::json!({"ok": true}).to_string(), origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            }
        }
        (Method::Post, "/api/replay/start") => match serde_json::from_str::<ReplayOptions>(&body) {
            Ok(opts) => match state.ctrl.start_replay(opts) {
                Ok(st) => json_ok(&st, origin_ref),
                Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/replay/save") => match state.ctrl.save_replay() {
            Ok(dir) => json_response(200, serde_json::json!({"ok": true, "dir": dir}).to_string(), origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/replay/stop") => match state.ctrl.stop_replay() {
            Ok(st) => json_ok(&st, origin_ref),
            Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
        },
        (Method::Post, "/api/media/webcam") => match serde_json::from_str::<SaveWebcamPayload>(&body) {
            Ok(payload) => match validate_project_id(&payload.project_id) {
                Ok(safe_id) => match decode_data_url(&payload.data_url) {
                    Ok(bytes) => {
                        let out = media_dir().join(format!("{safe_id}.webcam.webm"));
                        match fs::write(&out, &bytes) {
                            Ok(()) => json_response(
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
        (Method::Post, "/api/ocr") => match serde_json::from_str::<OcrPayload>(&body) {
            Ok(payload) => {
                let path = std::path::Path::new(&payload.image_path);
                let canon_media = media_dir().canonicalize().unwrap_or_else(|_| media_dir());
                let valid = path
                    .canonicalize()
                    .ok()
                    .filter(|p| p.starts_with(&canon_media));
                match valid {
                    Some(safe_path) => {
                        let out = std::process::Command::new("tesseract")
                            .arg(&safe_path)
                            .arg("stdout")
                            .arg("--psm")
                            .arg("3")
                            .output();
                        match out {
                            Ok(o) if o.status.success() => {
                                let text = String::from_utf8_lossy(&o.stdout).trim().to_string();
                                let mut copied = false;
                                if payload.copy.unwrap_or(true) && !text.is_empty() {
                                    if let Ok(mut child) = std::process::Command::new("wl-copy")
                                        .stdin(std::process::Stdio::piped())
                                        .stdout(std::process::Stdio::null())
                                        .stderr(std::process::Stdio::null())
                                        .spawn()
                                    {
                                        if let Some(mut stdin) = child.stdin.take() {
                                            let _ = std::io::Write::write_all(
                                                &mut stdin,
                                                text.as_bytes(),
                                            );
                                        }
                                        copied = child.wait().is_ok_and(|s| s.success());
                                    }
                                }
                                json_response(
                                    200,
                                    serde_json::json!({"text": text, "copied": copied}).to_string(),
                                    origin_ref,
                                )
                            }
                            Ok(o) => json_response(
                                500,
                                serde_json::json!({"error": String::from_utf8_lossy(&o.stderr).trim()}).to_string(),
                                origin_ref,
                            ),
                            Err(e) => json_response(
                                500,
                                serde_json::json!({"error": format!("tesseract unavailable: {e}")}).to_string(),
                                origin_ref,
                            ),
                        }
                    }
                    None => json_response(
                        400,
                        serde_json::json!({"error": "invalid media path"}).to_string(),
                        origin_ref,
                    ),
                }
            }
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/screenshot/copy") => match serde_json::from_str::<CopyPathPayload>(&body) {
            Ok(payload) => {
                let path = std::path::Path::new(&payload.image_path);
                let canon_media = media_dir().canonicalize().unwrap_or_else(|_| media_dir());
                match path.canonicalize().ok().filter(|p| p.starts_with(&canon_media)) {
                    Some(safe_path) => match reaper_core::capture::copy_png_to_clipboard(&safe_path) {
                        Ok(()) => json_response(200, serde_json::json!({"copied": true}).to_string(), origin_ref),
                        Err(e) => json_response(500, serde_json::json!({"error": e}).to_string(), origin_ref),
                    },
                    None => json_response(400, serde_json::json!({"error": "invalid media path"}).to_string(), origin_ref),
                }
            }
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/reveal") => match serde_json::from_str::<RevealPayload>(&body) {
            Ok(payload) => {
                let target_dir = if let Some(ref folder) = payload.folder {
                    match folder.as_str() {
                        "exports" => {
                            let dir = exports_dir();
                            let _ = fs::create_dir_all(&dir);
                            Ok(dir)
                        }
                        "screenshots" => {
                            let dir = screenshots_dir();
                            let _ = fs::create_dir_all(&dir);
                            Ok(dir)
                        }
                        "media" => {
                            let dir = media_dir();
                            let _ = fs::create_dir_all(&dir);
                            Ok(dir)
                        }
                        _ => Err((400, "unknown folder target")),
                    }
                } else if let Some(ref raw_path) = payload.path {
                    let roots = [media_dir(), exports_dir(), screenshots_dir(), projects_dir()];
                    resolve_reveal_dir_in(raw_path, &roots)
                } else {
                    Err((400, "missing path or folder"))
                };
                match target_dir {
                    Ok(dir) => match spawn_reveal_file_manager(&dir) {
                        Ok(()) => json_response(
                            200,
                            serde_json::json!({"ok": true, "dir": dir.to_string_lossy()})
                                .to_string(),
                            origin_ref,
                        ),
                        Err(e) => json_response(
                            500,
                            serde_json::json!({"error": e}).to_string(),
                            origin_ref,
                        ),
                    },
                    Err((code, msg)) => json_response(
                        code,
                        serde_json::json!({"error": msg}).to_string(),
                        origin_ref,
                    ),
                }
            }
            Err(e) => json_response(
                400,
                serde_json::json!({"error": e.to_string()}).to_string(),
                origin_ref,
            ),
        },
        (Method::Post, "/api/export/png") => match serde_json::from_str::<SavePngPayload>(&body) {
            Ok(payload) => {
                let raw_name = payload
                    .filename
                    .unwrap_or_else(|| format!("reaper-shot-{}.png", epoch_secs()));
                match sanitize_filename(&raw_name) {
                    Ok(safe_name) => match decode_data_url(&payload.data_url) {
                        Ok(bytes) => {
                            if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                                json_response(
                                    400,
                                    serde_json::json!({"error": "invalid PNG image data"}).to_string(),
                                    origin_ref,
                                )
                            } else {
                                let copied = if payload.copy.unwrap_or(false) {
                                    copy_png_bytes_to_clipboard(&bytes).is_ok()
                                } else {
                                    false
                                };
                                match write_unique_png(&screenshots_dir(), &safe_name, &bytes) {
                                    Ok(out) => json_response(
                                        200,
                                        serde_json::json!({"path": out.to_string_lossy(), "copied": copied}).to_string(),
                                        origin_ref,
                                    ),
                                    Err(e) => json_response(500, serde_json::json!({"error": e}).to_string(), origin_ref),
                                }
                            }
                        }
                        Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
                    },
                    Err(e) => json_response(400, serde_json::json!({"error": e}).to_string(), origin_ref),
                }
            }
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, p) if p.starts_with("/api/projects/") && p.ends_with("/audio-mix") => {
            let id = p
                .trim_start_matches("/api/projects/")
                .trim_end_matches("/audio-mix");
            let override_cfg = if body.trim().is_empty() {
                None
            } else {
                serde_json::from_str::<reaper_audio::AudioMixConfig>(&body).ok()
            };
            match load_project(&projects_dir(), id) {
                Ok(ReaperProject::Video(mut vp)) => {
                    if let Some(cfg) = override_cfg {
                        vp.audio_mix = cfg;
                    }
                    let edl = reaper_scene::EditDecisionList::build(
                        vp.trim.start_ms,
                        vp.trim.end_ms,
                        &vp.trim.cuts,
                        vp.trim.speed,
                    );
                    let out_opus = media_dir().join(format!("{}.preview-mix.opus", vp.id));
                    let tmp_opus = media_dir().join(format!(
                        ".{}.preview-mix.{}.opus",
                        vp.id,
                        std::process::id()
                    ));
                    match reaper_audio::render_studio_mix_with_tracks(
                        std::path::Path::new(&vp.video_path),
                        &edl,
                        &vp.audio_mix,
                        &vp.audio_tracks,
                        &tmp_opus,
                    ) {
                        Ok(lufs) => match std::fs::rename(&tmp_opus, &out_opus) {
                            Ok(()) => {
                                vp.preview_audio_path =
                                    Some(out_opus.to_string_lossy().into_owned());
                                let _ = save_project(
                                    &projects_dir(),
                                    &ReaperProject::Video(vp.clone()),
                                );
                                json_response(
                                    200,
                                    serde_json::json!({
                                        "preview_audio_path": vp.preview_audio_path,
                                        "lufs": if lufs.is_finite() { Some(lufs) } else { None },
                                    })
                                    .to_string(),
                                    origin_ref,
                                )
                            }
                            Err(e) => {
                                let _ = std::fs::remove_file(&tmp_opus);
                                json_response(
                                    500,
                                    serde_json::json!({"error": format!("failed to publish preview mix: {e}")})
                                        .to_string(),
                                    origin_ref,
                                )
                            }
                        },
                        Err(e) => {
                            let _ = std::fs::remove_file(&tmp_opus);
                            json_response(
                                400,
                                serde_json::json!({"error": e.to_string()}).to_string(),
                                origin_ref,
                            )
                        }
                    }
                }
                Ok(_) => json_response(
                    400,
                    serde_json::json!({"error": "audio-mix only applies to video projects"})
                        .to_string(),
                    origin_ref,
                ),
                Err(e) => json_response(
                    404,
                    serde_json::json!({"error": e.to_string()}).to_string(),
                    origin_ref,
                ),
            }
        }
        (Method::Post, p) if p.starts_with("/api/projects/") && p.ends_with("/analyze") => {
            let id = p
                .trim_start_matches("/api/projects/")
                .trim_end_matches("/analyze");
            let opts = if body.trim().is_empty() {
                Ok(AnalyzeOptions::default())
            } else {
                serde_json::from_str::<AnalyzeOptions>(&body)
            };
            match opts {
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
                Ok(opts) => match load_project(&projects_dir(), id) {
                    Ok(ReaperProject::Video(mut v)) => match analyze_video_project(&v, &opts) {
                        Ok(report) => {
                            if opts.apply {
                                v.trim.cuts = report.cuts.iter().map(|c| [c.start_ms, c.end_ms]).collect();
                                if v.chapters.is_empty() && !report.chapters.is_empty() {
                                    v.chapters = report.chapters.clone();
                                }
                                if let Err(e) = save_project_cas(&projects_dir(), &ReaperProject::Video(v), None) {
                                    let _ = req.respond(json_response(
                                        500,
                                        serde_json::json!({"error": e.to_string()}).to_string(),
                                        origin_ref,
                                    ));
                                    return;
                                }
                            }
                            json_ok(&report, origin_ref)
                        }
                        Err(e) => json_response(500, serde_json::json!({"error": e}).to_string(), origin_ref),
                    },
                    _ => json_response(404, serde_json::json!({"error": "video project not found"}).to_string(), origin_ref),
                },
            }
        }
        (Method::Post, p) if p.starts_with("/api/projects/") && p.ends_with("/patch") => {
            let id = p
                .trim_start_matches("/api/projects/")
                .trim_end_matches("/patch");
            match serde_json::from_str::<AgentVideoPatch>(&body) {
                Ok(patch) => match load_project(&projects_dir(), id) {
                    Ok(ReaperProject::Video(mut v)) => {
                        apply_agent_patch(&mut v, patch);
                        match save_project_cas(&projects_dir(), &ReaperProject::Video(v), if_match) {
                            Ok(saved) => json_ok(&saved, origin_ref),
                            Err(SaveError::Conflict { current }) => json_response(
                                409,
                                serde_json::json!({"error": "stale project revision", "current_revision": current}).to_string(),
                                origin_ref,
                            ),
                            Err(SaveError::Io(e)) => json_response(
                                500,
                                serde_json::json!({"error": e.to_string()}).to_string(),
                                origin_ref,
                            ),
                        }
                    }
                    _ => json_response(404, serde_json::json!({"error": "video project not found"}).to_string(), origin_ref),
                },
                Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
            }
        }
        (Method::Post, "/api/agent/compose") => match serde_json::from_str::<AgentComposePayload>(&body) {
            Ok(spec) => {
                if !std::path::Path::new(&spec.video_path).exists() {
                    json_response(400, serde_json::json!({"error": "video_path does not exist"}).to_string(), origin_ref)
                } else {
                    let dur = spec.duration_ms.unwrap_or(10_000).max(500);
                    let mut proj = VideoProject {
                        id: new_id("vid"),
                        revision: 1,
                        title: spec.title,
                        created_at: now_iso(),
                        video_path: spec.video_path,
                        proxy_path: None,
                        peaks_path: None,
                        poster_path: None,
                        webcam_path: None,
                        telemetry_path: None,
                        cursor_baked_in: false,
                        audio_tracks: vec![],
                        first_frame_mono_us: None,
                        width: spec.width.unwrap_or(1920),
                        height: spec.height.unwrap_or(1080),
                        fps: spec.fps.unwrap_or(60),
                        duration_ms: dur,
                        backdrop: spec.backdrop.unwrap_or_default(),
                        frame: spec.frame.unwrap_or_default(),
                        trim: VideoTrimRange {
                            start_ms: 0,
                            end_ms: dur,
                            cuts: Vec::new(),
                            speed: spec.speed.unwrap_or(1.0).clamp(0.5, 4.0),
                        },
                        zooms: spec.zooms,
                        chapters: spec.chapters,
                        transition: spec.transition.unwrap_or_else(|| "fade".into()),
                        smooth_cursor: true,
                        click_ripples: true,
                        show_keystrokes: false,
                        cursor_scale: 1.15,
                        webcam: spec.webcam.unwrap_or_default(),
                        audio_mix: reaper_audio::AudioMixConfig::default(),
                        preview_audio_path: None,
                        monitor_tracks: Vec::new(),
                        monitor_switches: Vec::new(),
                        monitor_transition_ms: 320,
                        telemetry: None,
                    };
                    if spec.auto_cut {
                        if let Ok(rep) = analyze_video_project(&proj, &AnalyzeOptions::default()) {
                            proj.trim.cuts = rep.cuts.iter().map(|c| [c.start_ms, c.end_ms]).collect();
                            if proj.chapters.is_empty() {
                                proj.chapters = rep.chapters;
                            }
                        }
                    }
                    let _ = save_project(&projects_dir(), &ReaperProject::Video(proj.clone()));
                    let rendered = if let Some(preset) = spec.export_preset {
                        match export_video(
                            &proj,
                            &ExportOptions {
                                preset,
                                fps: proj.fps,
                                max_height: None,
                                output_name: spec.output_name,
                            },
                        ) {
                            Ok(r) => Some(r),
                            Err(e) => {
                                let _ = req.respond(json_response(
                                    500,
                                    serde_json::json!({"error": e, "project": proj}).to_string(),
                                    origin_ref,
                                ));
                                return;
                            }
                        }
                    } else {
                        None
                    };
                    json_response(
                        200,
                        serde_json::json!({"project": proj, "export": rendered}).to_string(),
                        origin_ref,
                    )
                }
            }
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        (Method::Post, "/api/export/video") => match serde_json::from_str::<ExportPayload>(&body) {
            Ok(payload) => match load_project(&projects_dir(), &payload.project_id) {
                Ok(ReaperProject::Video(v)) => {
                    if let Some(exp_rev) = payload.expected_revision {
                        if v.revision != exp_rev {
                            let _ = req.respond(json_response(
                                409,
                                serde_json::json!({
                                    "error": "stale project revision before export",
                                    "current_revision": v.revision
                                })
                                .to_string(),
                                origin_ref,
                            ));
                            return;
                        }
                    }
                    if state.ctrl.status().recording {
                        let _ = req.respond(json_response(
                            409,
                            serde_json::json!({"error": "cannot run NVENC export while a recording is active"}).to_string(),
                            origin_ref,
                        ));
                        return;
                    }
                    match export_video(&v, &payload.options) {
                        Ok(res) => json_ok(&res, origin_ref),
                        Err(e) => json_response(500, serde_json::json!({"error": e}).to_string(), origin_ref),
                    }
                }
                _ => json_response(404, serde_json::json!({"error": "video project not found"}).to_string(), origin_ref),
            },
            Err(e) => json_response(400, serde_json::json!({"error": e.to_string()}).to_string(), origin_ref),
        },
        _ => json_response(404, serde_json::json!({"error": "not found"}).to_string(), origin_ref),
    };
    let _ = req.respond(resp);
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port: u16 = std::env::var("REAPER_BRIDGE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(1421);
    let _lock = acquire_single_instance_lock(port).map_err(|e| {
        eprintln!("reaper-bridge: {e}");
        e
    })?;
    let addr = format!("127.0.0.1:{port}");
    let server = Server::http(&addr).map_err(|e| format!("bind {addr}: {e}"))?;
    let api_token = generate_token()?;
    let session_secret = random_hex(24)?;
    let token_path = write_token_file(&api_token);
    eprintln!(
        "reaper-bridge {} listening on http://{addr} (token: {})",
        env!("CARGO_PKG_VERSION"),
        token_path
            .as_ref()
            .map_or_else(|| "env".into(), |p| p.display().to_string())
    );

    let state = Arc::new(BridgeState {
        ctrl: RecorderController::new(),
        port,
        api_token,
        session_secret,
        pending_codes: Mutex::new(HashMap::new()),
        last_activity_secs: AtomicU64::new(epoch_secs()),
        catalog_seq: AtomicU64::new(1),
        open_state: Mutex::new(OpenState::default()),
    });

    {
        let st_cb = Arc::clone(&state);
        state
            .ctrl
            .set_on_catalog_change(Arc::new(move || st_cb.bump_catalog()));
    }

    let recovered = state.ctrl.recover_orphaned_recordings();
    if !recovered.is_empty() {
        eprintln!(
            "reaper-bridge: recovered {} interrupted take(s)",
            recovered.len()
        );
    }

    if let Some(idle_secs) = std::env::var("REAPER_IDLE_EXIT_SECS")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|&v| v > 0)
    {
        let watch = Arc::clone(&state);
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(15));
            let st = watch.ctrl.status();
            if st.recording || st.replay_active {
                watch.touch();
                continue;
            }
            let last = watch.last_activity_secs.load(Ordering::Relaxed);
            if epoch_secs().saturating_sub(last) >= idle_secs {
                eprintln!("reaper-bridge: idle for {idle_secs}s, exiting cleanly");
                std::process::exit(0);
            }
        });
    }

    let (tx, rx) = mpsc::sync_channel::<Request>(64);
    let shared_rx = Arc::new(Mutex::new(rx));
    for _ in 0..WORKER_COUNT {
        let rx_c = Arc::clone(&shared_rx);
        let st_c = Arc::clone(&state);
        std::thread::spawn(move || loop {
            let next = {
                let guard = rx_c
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                guard.recv()
            };
            match next {
                Ok(req) => handle_request(req, Arc::clone(&st_c)),
                Err(_) => break,
            }
        });
    }

    for req in server.incoming_requests() {
        if let Err(mpsc::TrySendError::Full(req)) = tx.try_send(req) {
            let _ = req.respond(json_response(
                503,
                serde_json::json!({"error": "bridge busy"}).to_string(),
                None,
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_and_csrf_guards_block_rebinding_and_sibling_localhost_ports() {
        assert!(is_valid_host("127.0.0.1:1421", 1421));
        assert!(is_valid_host("localhost:1421", 1421));
        assert!(!is_valid_host("evil.local:1421", 1421));
        assert!(!is_valid_host("127.0.0.1:3000", 1421));

        assert!(
            validate_browser_csrf(Some("http://127.0.0.1:1421"), Some("same-origin"), 1421).is_ok()
        );
        assert!(
            validate_browser_csrf(Some("http://127.0.0.1:3000"), Some("same-site"), 1421).is_err()
        );
        assert!(
            validate_browser_csrf(Some("https://evil.example"), Some("cross-site"), 1421).is_err()
        );
        assert!(validate_browser_csrf(None, Some("cross-site"), 1421).is_err());
        assert!(validate_browser_csrf(None, None, 1421).is_ok());
    }

    #[test]
    fn one_time_code_is_single_use_and_rejects_replay() {
        let state = BridgeState {
            ctrl: RecorderController::new(),
            port: 1421,
            api_token: "tok".into(),
            session_secret: "sess".into(),
            pending_codes: Mutex::new(HashMap::new()),
            last_activity_secs: AtomicU64::new(0),
            catalog_seq: AtomicU64::new(1),
            open_state: Mutex::new(OpenState::default()),
        };
        let code = state.mint_one_time_code().unwrap();
        assert!(state.consume_one_time_code(&code));
        assert!(!state.consume_one_time_code(&code));
        assert!(!state.consume_one_time_code("wrong-code"));

        state.request_open_project(Some("vid-123".into()));
        let (_, seq1, pid1) = state.snapshot_sync();
        assert_eq!(seq1, 1);
        assert_eq!(pid1.as_deref(), Some("vid-123"));
        // Focus-only open must preserve pending project selection
        state.request_open_project(None);
        let (_, seq2, pid2) = state.snapshot_sync();
        assert_eq!(seq2, 1);
        assert_eq!(pid2.as_deref(), Some("vid-123"));
    }

    #[test]
    fn static_asset_mimes_include_fonts_and_wasm() {
        assert_eq!(mime_for_asset("geist-latin.woff2"), "font/woff2");
        assert_eq!(mime_for_asset("instrument.woff"), "font/woff");
        assert_eq!(mime_for_asset("reaper_scene.wasm"), "application/wasm");
        assert_eq!(
            mime_for_asset("index.js"),
            "application/javascript; charset=utf-8"
        );
        assert_eq!(mime_for_asset("index.css"), "text/css; charset=utf-8");
    }

    #[test]
    fn cookie_extraction_reads_session_cleanly() {
        assert_eq!(
            extract_cookie("foo=bar; reaper_session=abc123; baz=qux", "reaper_session"),
            Some("abc123")
        );
        assert_eq!(extract_cookie("foo=bar", "reaper_session"), None);
    }

    #[test]
    fn reveal_dir_confines_paths_to_allowed_roots() {
        let base = std::env::temp_dir().join(format!("reaper-reveal-{}", std::process::id()));
        let allowed = base.join("allowed");
        let outside = base.join("outside");
        let _ = fs::create_dir_all(&allowed);
        let _ = fs::create_dir_all(&outside);
        let inside_file = allowed.join("clip.mp4");
        let outside_file = outside.join("secret.txt");
        let _ = fs::write(&inside_file, b"ok");
        let _ = fs::write(&outside_file, b"nope");

        let roots = [allowed.clone()];
        let canon_allowed = allowed.canonicalize().unwrap_or(allowed.clone());
        let resolved = resolve_reveal_dir_in(&inside_file.to_string_lossy(), &roots);
        assert_eq!(resolved, Ok(canon_allowed.clone()));

        let deleted_inside = allowed.join("gone-export.mp4");
        assert_eq!(
            resolve_reveal_dir_in(&deleted_inside.to_string_lossy(), &roots),
            Ok(canon_allowed)
        );
        assert_eq!(
            resolve_reveal_dir_in(&outside_file.to_string_lossy(), &roots),
            Err((400, "path outside allowed Reaper folders"))
        );
        assert_eq!(
            resolve_reveal_dir_in("/etc/passwd", &roots),
            Err((400, "path outside allowed Reaper folders"))
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn write_unique_png_never_overwrites_existing_files() {
        let dir = std::env::temp_dir().join(format!("reaper-png-unique-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let png = b"\x89PNG\r\n\x1a\nfake-payload";
        let first = write_unique_png(&dir, "shot.png", png);
        assert!(first.is_ok());
        let second = write_unique_png(&dir, "shot.png", png);
        assert!(second.is_ok());
        assert_ne!(first, second);
        assert!(second
            .ok()
            .is_some_and(|p| p.file_name().is_some_and(|n| n == "shot-2.png")));
        assert!(write_unique_png(&dir, "evil.desktop", b"not-png").is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
