//! The timeline filmstrip: evenly spaced frames of a take in one JPEG sprite, made in a
//! single ffmpeg pass, so the studio never decodes the video a second time to draw the
//! thumbnails under the timeline or the frame under the pointer.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::capture::low_priority_ffmpeg;
use crate::project::{
    load_project, media_dir, projects_dir, validate_project_id, write_file_durable, ReaperProject,
    VideoProject,
};

/// Width of one tile; the hover card shows tiles at about this size.
pub const TILE_W: u32 = 160;
pub const COLS: u32 = 10;
pub const MAX_TILES: u32 = 300;
/// The scrub proxy has a keyframe every half second; tiles closer than that would repeat.
pub const MIN_INTERVAL_MS: u64 = 500;
const VERSION: u32 = 1;

/// Where each frame sits in the sprite: tile `k` shows the frame at `k * interval_ms`,
/// at column `k % cols`, row `k / cols`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Filmstrip {
    pub version: u32,
    pub cols: u32,
    pub rows: u32,
    pub count: u32,
    pub tile_w: u32,
    pub tile_h: u32,
    pub interval_ms: u64,
    /// The sprite on disk; filled in when it is read back.
    #[serde(default)]
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FilmstripError {
    /// Another request or the post-capture job is making it now.
    Busy,
    /// The take has no readable video, or ffmpeg could not read it.
    Unavailable,
}

fn even(v: f64) -> u32 {
    let n = v.round().max(2.0) as u32;
    n + n % 2
}

/// The sprite's grid for a take of this size and length: one tile per half second, at
/// most MAX_TILES spread over the whole take.
pub fn layout(width: u32, height: u32, duration_ms: u64) -> Filmstrip {
    let interval_ms = duration_ms
        .div_ceil(u64::from(MAX_TILES))
        .max(MIN_INTERVAL_MS);
    let count = duration_ms
        .div_ceil(interval_ms)
        .clamp(1, u64::from(MAX_TILES)) as u32;
    let tile_h =
        even(f64::from(TILE_W) * f64::from(height.max(1)) / f64::from(width.max(1))).clamp(32, 320);
    let cols = COLS.min(count);
    Filmstrip {
        version: VERSION,
        cols,
        rows: count.div_ceil(cols),
        count,
        tile_w: TILE_W,
        tile_h,
        interval_ms,
        path: String::new(),
    }
}

fn sprite_path(media: &Path, id: &str) -> PathBuf {
    media.join(format!("{id}.filmstrip.jpg"))
}

fn meta_path(media: &Path, id: &str) -> PathBuf {
    media.join(format!("{id}.filmstrip.json"))
}

/// The filmstrip already made for take `id`, if its sprite is still on disk.
pub fn load(media: &Path, id: &str) -> Option<Filmstrip> {
    let raw = fs::read_to_string(meta_path(media, id)).ok()?;
    let mut f: Filmstrip = serde_json::from_str(&raw).ok()?;
    let sprite = sprite_path(media, id);
    if f.version != VERSION || !sprite.is_file() {
        return None;
    }
    f.path = sprite.to_string_lossy().into_owned();
    Some(f)
}

/// Makes the sprite from `source` in one pass. `keyframes_only` decodes only keyframes,
/// which is right for the scrub proxy (one every half second) and many times faster.
pub fn generate(
    source: &Path,
    grid: &Filmstrip,
    media: &Path,
    id: &str,
    keyframes_only: bool,
) -> Option<Filmstrip> {
    let tmp = media.join(format!(
        ".{id}.filmstrip.{}.part.jpg",
        Uuid::new_v4().simple()
    ));
    let pad_s = grid.interval_ms as f64 / 1000.0;
    let vf = format!(
        "tpad=stop_mode=clone:stop_duration={pad_s},fps=1000/{},scale={}:{}:flags=bilinear,setsar=1,tile={}x{}",
        grid.interval_ms, grid.tile_w, grid.tile_h, grid.cols, grid.rows
    );
    let mut cmd = low_priority_ffmpeg();
    cmd.args(["-y", "-loglevel", "error"]);
    if keyframes_only {
        cmd.args(["-skip_frame", "nokey"]);
    }
    cmd.arg("-i")
        .arg(source)
        .args(["-an", "-sn", "-vf", &vf, "-frames:v", "1", "-q:v", "5"])
        .arg(&tmp);
    let ok = cmd.status().is_ok_and(|s| s.success())
        && fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600)).is_ok();
    let sprite = sprite_path(media, id);
    if !ok || fs::rename(&tmp, &sprite).is_err() {
        let _ = fs::remove_file(&tmp);
        return None;
    }
    let json = serde_json::to_vec(grid).ok()?;
    write_file_durable(&meta_path(media, id), &json).ok()?;
    load(media, id)
}

static IN_FLIGHT: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The take's filmstrip, made now if there is none yet: from the scrub proxy when it
/// exists (keyframes only), else from the recording.
pub fn ensure(vp: &VideoProject, media: &Path) -> Result<Filmstrip, FilmstripError> {
    let id = validate_project_id(&vp.id).map_err(|_| FilmstripError::Unavailable)?;
    if let Some(f) = load(media, &id) {
        return Ok(f);
    }
    let proxy = vp
        .proxy_path
        .as_deref()
        .map(Path::new)
        .filter(|p| p.is_file());
    let (source, keyframes_only) = match proxy {
        Some(p) => (p, true),
        None if Path::new(&vp.video_path).is_file() => (Path::new(vp.video_path.as_str()), false),
        None => return Err(FilmstripError::Unavailable),
    };
    {
        let mut busy = IN_FLIGHT
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if busy.contains(&id) {
            return Err(FilmstripError::Busy);
        }
        busy.push(id.clone());
    }
    let grid = layout(vp.width, vp.height, vp.duration_ms);
    let made = generate(source, &grid, media, &id, keyframes_only);
    IN_FLIGHT
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .retain(|x| x != &id);
    made.ok_or(FilmstripError::Unavailable)
}

/// The post-capture job: makes the filmstrip for a take that was just saved, after its
/// proxy, so the first open of the take already has it.
pub fn filmstrip_job(project_id: &str) {
    if let Ok(ReaperProject::Video(vp)) = load_project(&projects_dir(), project_id) {
        let _ = ensure(&vp, &media_dir());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn a_short_take_gets_a_tile_every_half_second() {
        let g = layout(1920, 1080, 40_000);
        assert_eq!(g.interval_ms, 500);
        assert_eq!(g.count, 80);
        assert_eq!((g.cols, g.rows), (10, 8));
        assert_eq!((g.tile_w, g.tile_h), (160, 90));
    }

    #[test]
    fn a_long_take_spreads_at_most_max_tiles_over_its_length() {
        let g = layout(2560, 1440, 10 * 60 * 1000);
        assert_eq!(g.interval_ms, 2000);
        assert_eq!(g.count, MAX_TILES);
        assert!(u64::from(g.count) * g.interval_ms >= 10 * 60 * 1000);
        let odd = layout(1920, 1080, 3_600_001);
        assert!(odd.count <= MAX_TILES);
        assert!(u64::from(odd.count) * odd.interval_ms >= 3_600_001);
    }

    #[test]
    fn a_tiny_or_odd_take_still_gets_one_even_sized_tile() {
        let g = layout(1080, 1920, 300);
        assert_eq!((g.count, g.cols, g.rows), (1, 1, 1));
        assert_eq!(g.tile_h % 2, 0);
        assert_eq!(g.tile_h, 284);
        let flat = layout(5000, 100, 1000);
        assert_eq!(flat.tile_h, 32);
    }

    fn ffmpeg_works() -> bool {
        Command::new("ffmpeg")
            .arg("-version")
            .output()
            .is_ok_and(|o| o.status.success())
    }

    fn probe_size(path: &Path) -> Option<(u32, u32)> {
        let out = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0",
            ])
            .arg(path)
            .output()
            .ok()?;
        let s = String::from_utf8(out.stdout).ok()?;
        let mut it = s.trim().split(',').map(|n| n.parse::<u32>().ok());
        Some((it.next()??, it.next()??))
    }

    #[test]
    fn one_pass_makes_the_whole_grid_and_reads_back() {
        if !ffmpeg_works() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("reaper-film-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("in.mp4");
        let made = Command::new("ffmpeg")
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i"])
            .arg("testsrc2=size=320x180:rate=30:duration=6")
            .args([
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-g",
                "15",
                "-bf",
                "0",
            ])
            .args(["-pix_fmt", "yuv420p"])
            .arg(&src)
            .status()
            .unwrap();
        assert!(made.success());
        let grid = layout(320, 180, 6_000);
        assert_eq!((grid.count, grid.cols, grid.rows), (12, 10, 2));
        for keyframes_only in [false, true] {
            let _ = fs::remove_file(sprite_path(&dir, "take"));
            let f = generate(&src, &grid, &dir, "take", keyframes_only).expect("sprite");
            assert_eq!(f.path, sprite_path(&dir, "take").to_string_lossy());
            assert_eq!(probe_size(Path::new(&f.path)), Some((1600, 180)));
            let mode = fs::metadata(&f.path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
            assert_eq!(load(&dir, "take").map(|l| l.count), Some(12));
        }
        let leftovers = fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().contains(".part"))
            .count();
        assert_eq!(leftovers, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_sprite_is_not_read_back() {
        let dir = std::env::temp_dir().join(format!("reaper-film-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        let grid = layout(1920, 1080, 4_000);
        fs::write(meta_path(&dir, "gone"), serde_json::to_vec(&grid).unwrap()).unwrap();
        assert_eq!(load(&dir, "gone"), None);
        let _ = fs::remove_dir_all(&dir);
    }
}
