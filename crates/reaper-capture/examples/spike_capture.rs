use anyhow::Result;
use reaper_capture::wayland_probe::probe_wayland_capture;

fn main() -> Result<()> {
    let report = probe_wayland_capture()?;
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}
