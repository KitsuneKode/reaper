use reaper_core::ai_cut::{
    analyze_video_project, apply_agent_patch, AgentVideoPatch, AnalyzeOptions,
};
use reaper_core::export::{export_video, ExportOptions, ExportPreset};
use reaper_core::project::{
    list_projects_full, load_project, media_dir, new_id, projects_dir, save_project_cas,
    write_file_durable, ReaperProject, VideoProject,
};
use reaper_core::telemetry::{generate_auto_zooms, CursorSample, KeystrokeEvent, TelemetrySidecar};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RpcRequest {
    #[serde(default)]
    jsonrpc: String,
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SecretFinding {
    pub kind: String,
    pub preview: String,
}

/// Pure local secret/PII scanner over OCR text (runs before any frame is shared with a cloud model).
pub fn scan_text_for_secrets(text: &str) -> Vec<SecretFinding> {
    let mut findings = Vec::new();
    let prefixes: &[(&str, &str)] = &[
        ("sk-", "openai_or_stripe_key"),
        ("ghp_", "github_pat"),
        ("gho_", "github_oauth_token"),
        ("ghs_", "github_app_token"),
        ("github_pat_", "github_fine_pat"),
        ("glpat-", "gitlab_pat"),
        ("npm_", "npm_token"),
        ("hf_", "huggingface_token"),
        ("AKIA", "aws_access_key"),
        ("AIza", "google_api_key"),
        ("xoxb-", "slack_bot_token"),
        ("xoxp-", "slack_user_token"),
        ("xapp-", "slack_app_token"),
        ("eyJ", "jwt_token"),
    ];
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.contains("BEGIN") && trimmed.contains("PRIVATE KEY") {
            findings.push(SecretFinding {
                kind: "private_key_pem".into(),
                preview: "-----BEGIN ... PRIVATE KEY-----".into(),
            });
            continue;
        }
        for tok in trimmed.split(|c: char| {
            c.is_whitespace()
                || matches!(
                    c,
                    '=' | ':' | '"' | '\'' | ',' | ';' | '(' | ')' | '{' | '}'
                )
        }) {
            let clean = tok.trim();
            if clean.len() < 16 {
                continue;
            }
            for &(pfx, kind) in prefixes {
                if clean.starts_with(pfx) {
                    let head: String = clean.chars().take(8).collect();
                    findings.push(SecretFinding {
                        kind: kind.into(),
                        preview: format!("{head}…({} chars)", clean.len()),
                    });
                    break;
                }
            }
        }
    }
    findings
}

fn ocr_file_with_bin(bin: &str, path: &Path) -> Result<String, String> {
    let out = Command::new(bin)
        .arg(path)
        .arg("stdout")
        .arg("--psm")
        .arg("3")
        .output()
        .map_err(|e| format!("{bin} failed: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            format!("{bin} exited with status {}", out.status)
        } else {
            err
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn scan_image_fail_closed(bin: &str, path: &Path) -> (Vec<SecretFinding>, Option<String>, bool) {
    match ocr_file_with_bin(bin, path) {
        Ok(txt) => {
            let findings = scan_text_for_secrets(&txt);
            let safe = findings.is_empty();
            (findings, None, safe)
        }
        Err(err) => (Vec::new(), Some(err), false),
    }
}

fn merge_cuts(existing: &[[u64; 2]], added: &[[u64; 2]]) -> Vec<[u64; 2]> {
    let mut all: Vec<[u64; 2]> = existing
        .iter()
        .chain(added.iter())
        .copied()
        .filter(|[a, b]| b > a)
        .collect();
    all.sort_by_key(|[a, b]| (*a, *b));
    let mut merged: Vec<[u64; 2]> = Vec::with_capacity(all.len());
    for [a, b] in all {
        if let Some(last) = merged.last_mut() {
            if a <= last[1] {
                if b > last[1] {
                    last[1] = b;
                }
                continue;
            }
        }
        merged.push([a, b]);
    }
    merged
}

struct ContactSheetResult {
    sheet_path: PathBuf,
    findings: Vec<SecretFinding>,
    scan_error: Option<String>,
    safe_for_cloud_vision: bool,
}

fn render_contact_sheet_and_scan(
    vp: &VideoProject,
    cols: u32,
    rows: u32,
) -> Result<ContactSheetResult, String> {
    let cols = cols.clamp(1, 6);
    let rows = rows.clamp(1, 4);
    let total = (cols * rows).max(1);
    let video_path = Path::new(&vp.video_path);
    let out_path = media_dir().join(format!("{}.contact-sheet.png", vp.id));

    let tmp_dir =
        std::env::temp_dir().join(format!("reaper-mcp-sheet-{}-{}", vp.id, std::process::id()));
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("failed to create temp dir: {e}"))?;

    let start_ms = vp.trim.start_ms.min(vp.duration_ms);
    let end_ms = vp
        .trim
        .end_ms
        .max(start_ms.saturating_add(250))
        .min(vp.duration_ms.max(start_ms.saturating_add(250)));
    let span_ms = end_ms.saturating_sub(start_ms).max(1);

    let mut extracted: Vec<PathBuf> = Vec::with_capacity(total as usize);
    let mut findings: Vec<SecretFinding> = Vec::new();
    let mut scan_error: Option<String> = None;

    for i in 0..total {
        let frac = if total == 1 {
            0.5
        } else {
            (i as f64 + 0.5) / total as f64
        };
        let ts_s = (start_ms as f64 + span_ms as f64 * frac) / 1000.0;
        let frame_path = tmp_dir.join(format!("frame_{:02}.png", i + 1));
        let ok = Command::new("ffmpeg")
            .args([
                "-y",
                "-loglevel",
                "error",
                "-ss",
                &format!("{ts_s:.3}"),
                "-i",
            ])
            .arg(video_path)
            .args(["-frames:v", "1"])
            .arg(&frame_path)
            .status()
            .is_ok_and(|s| s.success());
        if ok && frame_path.exists() {
            let (f, err, _) = scan_image_fail_closed("tesseract", &frame_path);
            findings.extend(f);
            if scan_error.is_none() && err.is_some() {
                scan_error = err;
            }
            extracted.push(frame_path);
        }
    }

    if extracted.is_empty() {
        let _ = fs::remove_dir_all(&tmp_dir);
        return Err(format!(
            "could not extract frames for {total}-frame contact sheet"
        ));
    }

    let tile_filter = format!("scale=480:-2,tile={cols}x{rows}");
    let pattern = tmp_dir.join("frame_%02d.png");
    let st = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error", "-framerate", "1", "-i"])
        .arg(&pattern)
        .args(["-frames:v", "1", "-vf", &tile_filter])
        .arg(&out_path)
        .status()
        .map_err(|e| {
            let _ = fs::remove_dir_all(&tmp_dir);
            format!("ffmpeg contact sheet tile failed: {e}")
        })?;
    let _ = fs::remove_dir_all(&tmp_dir);

    if !st.success() || !out_path.exists() {
        return Err(format!("could not render {total}-frame contact sheet"));
    }
    let safe = scan_error.is_none() && findings.is_empty();
    Ok(ContactSheetResult {
        sheet_path: out_path,
        findings,
        scan_error,
        safe_for_cloud_vision: safe,
    })
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "reaper_list_projects",
            "description": "List all saved Reaper video and screenshot projects on disk.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "reaper_get_project",
            "description": "Load a Reaper project's full JSON metadata (timeline, zooms, cuts, chapters, backdrop, audio mix).",
            "inputSchema": {
                "type": "object",
                "properties": { "project_id": { "type": "string" } },
                "required": ["project_id"]
            }
        },
        {
            "name": "reaper_patch_project",
            "description": "Apply a structured edit patch (cuts, zooms, chapters, backdrop, transition, speed) to a video project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string" },
                    "patch": { "type": "object" },
                    "expected_revision": { "type": "integer", "minimum": 0 }
                },
                "required": ["project_id", "patch"]
            }
        },
        {
            "name": "reaper_analyze_silences",
            "description": "Detect silent pauses and chapters in a recorded video project, optionally applying cuts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string" },
                    "apply": { "type": "boolean" },
                    "expected_revision": { "type": "integer", "minimum": 0 }
                },
                "required": ["project_id"]
            }
        },
        {
            "name": "reaper_render_contact_sheet",
            "description": "Render a 3x2 visual contact sheet PNG for a video project and run a local OCR secret scan on it.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string" },
                    "cols": { "type": "integer" },
                    "rows": { "type": "integer" }
                },
                "required": ["project_id"]
            }
        },
        {
            "name": "reaper_scan_secrets",
            "description": "Run local Tesseract OCR + secret-pattern scan on an image path inside Reaper's media directory.",
            "inputSchema": {
                "type": "object",
                "properties": { "image_path": { "type": "string" } },
                "required": ["image_path"]
            }
        },
        {
            "name": "reaper_write_demo_script",
            "description": "Agent-directed demos: write scripted cursor positions, clicks, and keystrokes directly into a video project's telemetry and regenerate auto-zooms.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string" },
                    "samples": { "type": "array" },
                    "keystrokes": { "type": "array" },
                    "zoom_scale": { "type": "number" },
                    "expected_revision": { "type": "integer", "minimum": 0 }
                },
                "required": ["project_id", "samples"]
            }
        },
        {
            "name": "reaper_export_video",
            "description": "Export a Reaper video project with the compositor and Studio audio mix.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string" },
                    "preset": { "type": "string", "enum": ["share", "sharp", "showcase", "gif"] },
                    "fps": { "type": "integer" },
                    "max_size_mb": { "type": "number", "exclusiveMinimum": 0 },
                    "output_name": { "type": "string" }
                },
                "required": ["project_id"]
            }
        }
    ])
}

fn load_video_for_edit(dir: &Path, id: &str, args: &Value) -> Result<VideoProject, String> {
    let ReaperProject::Video(video) = load_project(dir, id).map_err(|e| e.to_string())? else {
        return Err("project is not a video project".into());
    };
    if let Some(expected) = args.get("expected_revision") {
        let expected = expected
            .as_u64()
            .ok_or("expected_revision must be a nonnegative integer")?;
        if expected != video.revision {
            return Err(format!(
                "stale project revision (current revision: {})",
                video.revision
            ));
        }
    }
    Ok(video)
}

fn save_video_edit(dir: &Path, video: VideoProject) -> Result<ReaperProject, String> {
    let revision = video.revision;
    save_project_cas(dir, &ReaperProject::Video(video), Some(revision)).map_err(|e| e.to_string())
}

fn call_tool(name: &str, args: &Value) -> Result<Value, String> {
    let pdir = projects_dir();
    match name {
        "reaper_list_projects" => {
            let list = list_projects_full(&pdir);
            serde_json::to_value(list).map_err(|e| e.to_string())
        }
        "reaper_get_project" => {
            let id = args["project_id"]
                .as_str()
                .ok_or_else(|| "project_id required".to_string())?;
            let proj = load_project(&pdir, id).map_err(|e| e.to_string())?;
            serde_json::to_value(proj).map_err(|e| e.to_string())
        }
        "reaper_patch_project" => {
            let id = args["project_id"]
                .as_str()
                .ok_or_else(|| "project_id required".to_string())?;
            let patch: AgentVideoPatch =
                serde_json::from_value(args["patch"].clone()).map_err(|e| e.to_string())?;
            let mut vp = load_video_for_edit(&pdir, id, args)?;
            apply_agent_patch(&mut vp, patch);
            let saved = save_video_edit(&pdir, vp)?;
            let ReaperProject::Video(video) = saved else {
                return Err("saved project is not a video project".into());
            };
            serde_json::to_value(video).map_err(|e| e.to_string())
        }
        "reaper_analyze_silences" => {
            let id = args["project_id"]
                .as_str()
                .ok_or_else(|| "project_id required".to_string())?;
            let apply = args["apply"].as_bool().unwrap_or(false);
            let mut vp = load_video_for_edit(&pdir, id, args)?;
            let rep = analyze_video_project(
                &vp,
                &AnalyzeOptions {
                    apply,
                    ..Default::default()
                },
            )?;
            if apply {
                let added: Vec<[u64; 2]> =
                    rep.cuts.iter().map(|c| [c.start_ms, c.end_ms]).collect();
                vp.trim.cuts = merge_cuts(&vp.trim.cuts, &added);
                if vp.chapters.is_empty() {
                    vp.chapters = rep.chapters.clone();
                }
                save_video_edit(&pdir, vp)?;
            }
            serde_json::to_value(rep).map_err(|e| e.to_string())
        }
        "reaper_render_contact_sheet" => {
            let id = args["project_id"]
                .as_str()
                .ok_or_else(|| "project_id required".to_string())?;
            let cols = args["cols"].as_u64().unwrap_or(3) as u32;
            let rows = args["rows"].as_u64().unwrap_or(2) as u32;
            let ReaperProject::Video(vp) = load_project(&pdir, id).map_err(|e| e.to_string())?
            else {
                return Err("project is not a video project".into());
            };
            let res = render_contact_sheet_and_scan(&vp, cols, rows)?;
            Ok(json!({
                "contact_sheet_path": res.sheet_path.to_string_lossy(),
                "secret_warnings": res.findings,
                "scan_error": res.scan_error,
                "safe_for_cloud_vision": res.safe_for_cloud_vision,
            }))
        }
        "reaper_scan_secrets" => {
            let raw_path = args["image_path"]
                .as_str()
                .ok_or_else(|| "image_path required".to_string())?;
            let canon_media = media_dir().canonicalize().unwrap_or_else(|_| media_dir());
            let safe = Path::new(raw_path)
                .canonicalize()
                .ok()
                .filter(|p| p.starts_with(&canon_media))
                .ok_or_else(|| "image_path must be inside Reaper media directory".to_string())?;
            let (findings, scan_error, is_safe) = scan_image_fail_closed("tesseract", &safe);
            Ok(json!({
                "image_path": safe.to_string_lossy(),
                "findings": findings,
                "scan_error": scan_error,
                "safe_for_cloud_vision": is_safe,
            }))
        }
        "reaper_write_demo_script" => {
            let id = args["project_id"]
                .as_str()
                .ok_or_else(|| "project_id required".to_string())?;
            let mut samples: Vec<CursorSample> =
                serde_json::from_value(args["samples"].clone()).map_err(|e| e.to_string())?;
            let mut keystrokes: Vec<KeystrokeEvent> = if args["keystrokes"].is_array() {
                serde_json::from_value(args["keystrokes"].clone()).map_err(|e| e.to_string())?
            } else {
                Vec::new()
            };
            let zoom_scale = args["zoom_scale"].as_f64().unwrap_or(2.0);
            let mut vp = load_video_for_edit(&pdir, id, args)?;
            for s in &mut samples {
                s.x = s.x.clamp(0.0, 1.0);
                s.y = s.y.clamp(0.0, 1.0);
                s.t_ms = s.t_ms.min(vp.duration_ms);
            }
            samples.sort_by_key(|s| s.t_ms);
            for k in &mut keystrokes {
                k.t_ms = k.t_ms.min(vp.duration_ms);
            }
            keystrokes.sort_by_key(|k| k.t_ms);
            let tel_path = media_dir().join(format!("{}-{}.kcap.json", vp.id, new_id("demo")));
            let sidecar = TelemetrySidecar {
                version: 1,
                width: vp.width,
                height: vp.height,
                fps: vp.fps,
                duration_ms: vp.duration_ms,
                samples: samples.clone(),
                keystrokes: keystrokes.clone(),
            };
            let json_str = serde_json::to_string_pretty(&sidecar).map_err(|e| e.to_string())?;
            write_file_durable(&tel_path, json_str.as_bytes()).map_err(|e| e.to_string())?;
            vp.telemetry_path = Some(tel_path.to_string_lossy().into_owned());
            vp.zooms = generate_auto_zooms(&samples, vp.duration_ms, zoom_scale);
            if !keystrokes.is_empty() {
                vp.show_keystrokes = true;
            }
            let zoom_count = vp.zooms.len();
            if let Err(err) = save_video_edit(&pdir, vp) {
                let _ = fs::remove_file(&tel_path);
                return Err(err);
            }
            Ok(json!({
                "ok": true,
                "telemetry_path": tel_path,
                "zoom_count": zoom_count,
                "keystroke_count": keystrokes.len(),
            }))
        }
        "reaper_export_video" => {
            let id = args["project_id"]
                .as_str()
                .ok_or_else(|| "project_id required".to_string())?;
            let preset = match args["preset"].as_str().unwrap_or("share") {
                "share" => ExportPreset::Share,
                "sharp" => ExportPreset::Sharp,
                "showcase" => ExportPreset::Showcase,
                "gif" => ExportPreset::Gif,
                preset => return Err(format!("unknown export preset: {preset}")),
            };
            let ReaperProject::Video(vp) = load_project(&pdir, id).map_err(|e| e.to_string())?
            else {
                return Err("project is not a video project".into());
            };
            let fps = args["fps"].as_u64().map(|v| v as u32).unwrap_or(vp.fps);
            let output_name = args["output_name"].as_str().map(str::to_string);
            let max_size_mb = args
                .get("max_size_mb")
                .map(|value| {
                    value
                        .as_f64()
                        .ok_or_else(|| "max_size_mb must be a number".to_string())
                })
                .transpose()?;
            let res = export_video(
                &vp,
                &ExportOptions {
                    preset,
                    fps,
                    max_height: None,
                    max_size_mb,
                    output_name,
                    canvas_height: None,
                    video_bitrate: None,
                    watermark: None,
                },
            )?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        _ => Err(format!("unknown tool: {name}")),
    }
}

fn handle_rpc(req: &RpcRequest) -> Option<Value> {
    let id = req.id.clone()?;
    let result = match req.method.as_str() {
        "initialize" => Ok(json!({
            "protocolVersion": "2025-03-26",
            "capabilities": { "tools": {} },
            "serverInfo": {
                "name": "reaper-mcp",
                "version": env!("CARGO_PKG_VERSION"),
            }
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_definitions() })),
        "tools/call" => {
            let name = req.params["name"].as_str().unwrap_or("");
            let args = &req.params["arguments"];
            match call_tool(name, args) {
                Ok(val) => Ok(json!({
                    "content": [{
                        "type": "text",
                        "text": serde_json::to_string_pretty(&val).unwrap_or_default(),
                    }]
                })),
                Err(msg) => Ok(json!({
                    "isError": true,
                    "content": [{ "type": "text", "text": msg }]
                })),
            }
        }
        _ => Err((-32601, format!("method not found: {}", req.method))),
    };

    Some(match result {
        Ok(res) => json!({ "jsonrpc": "2.0", "id": id, "result": res }),
        Err((code, msg)) => {
            json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": msg } })
        }
    })
}

fn handle_rpc_line(trimmed: &str) -> Option<Value> {
    match serde_json::from_str::<RpcRequest>(trimmed) {
        Ok(req) => handle_rpc(&req),
        Err(e) => Some(json!({
            "jsonrpc": "2.0",
            "id": Value::Null,
            "error": {
                "code": -32700,
                "message": format!("parse error: {e}"),
            }
        })),
    }
}

fn main() {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line in stdin.lock().lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(resp) = handle_rpc_line(trimmed) {
            if let Ok(encoded) = serde_json::to_string(&resp) {
                let _ = writeln!(stdout, "{encoded}");
                let _ = stdout.flush();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_api_keys_jwts_and_private_keys_locally() {
        let sample = "OPENAI_API_KEY=sk-proj-1234567890abcdef1234\n\
                      GITHUB_TOKEN=ghp_1234567890abcdefghij\n\
                      GITLAB=glpat-1234567890abcdefghij\n\
                      HF=hf_1234567890abcdefghijkl\n\
                      -----BEGIN OPENSSH PRIVATE KEY-----\n\
                      normal text hello world";
        let findings = scan_text_for_secrets(sample);
        assert_eq!(findings.len(), 5);
        assert_eq!(findings[0].kind, "openai_or_stripe_key");
        assert_eq!(findings[1].kind, "github_pat");
        assert_eq!(findings[2].kind, "gitlab_pat");
        assert_eq!(findings[3].kind, "huggingface_token");
        assert_eq!(findings[4].kind, "private_key_pem");
    }

    #[test]
    fn ocr_failure_fails_closed_for_cloud_vision() {
        let (findings, err, safe) =
            scan_image_fail_closed("reaper-nonexistent-tesseract-bin", Path::new("/tmp/x.png"));
        assert!(findings.is_empty());
        assert!(err.is_some());
        assert!(!safe, "OCR failure must fail closed");
    }

    #[test]
    fn malformed_json_returns_parse_error_32700() {
        let resp = handle_rpc_line("{not valid json").unwrap();
        assert_eq!(resp["error"]["code"], -32700);
        assert!(resp["id"].is_null());
    }

    #[test]
    fn merge_cuts_preserves_existing_and_coalesces_overlaps() {
        let merged = merge_cuts(&[[1000, 2000], [5000, 6000]], &[[1500, 2500], [3000, 3500]]);
        assert_eq!(merged, vec![[1000, 2500], [3000, 3500], [5000, 6000]]);
    }

    #[test]
    fn mcp_initialize_and_tools_list_return_valid_jsonrpc() {
        let init = handle_rpc(&RpcRequest {
            jsonrpc: "2.0".into(),
            id: Some(json!(1)),
            method: "initialize".into(),
            params: json!({}),
        })
        .unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "reaper-mcp");

        let list = handle_rpc(&RpcRequest {
            jsonrpc: "2.0".into(),
            id: Some(json!(2)),
            method: "tools/list".into(),
            params: json!({}),
        })
        .unwrap();
        let tools = list["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 8);
        let export = tools
            .iter()
            .find(|tool| tool["name"] == "reaper_export_video")
            .unwrap();
        assert_eq!(
            export["inputSchema"]["properties"]["max_size_mb"]["type"],
            "number"
        );
    }
}
