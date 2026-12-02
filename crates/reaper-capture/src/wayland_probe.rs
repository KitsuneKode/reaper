use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{Duration, Instant};
use wayland_client::globals::{registry_queue_init, GlobalListContents};
use wayland_client::protocol::{wl_output, wl_registry, wl_shm};
use wayland_client::{Connection, Dispatch, QueueHandle, WEnum};
use wayland_protocols::ext::image_capture_source::v1::client::{
    ext_image_capture_source_v1::ExtImageCaptureSourceV1,
    ext_output_image_capture_source_manager_v1::ExtOutputImageCaptureSourceManagerV1,
};
use wayland_protocols::ext::image_copy_capture::v1::client::{
    ext_image_copy_capture_frame_v1::{self, ExtImageCopyCaptureFrameV1},
    ext_image_copy_capture_manager_v1::{self, ExtImageCopyCaptureManagerV1},
    ext_image_copy_capture_session_v1::{self, ExtImageCopyCaptureSessionV1},
};
use wayland_protocols::wp::linux_dmabuf::zv1::client::zwp_linux_dmabuf_v1::ZwpLinuxDmabufV1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutputProbeReport {
    pub output_name: String,
    pub buffer_size: (u32, u32),
    pub shm_formats: Vec<String>,
    pub dmabuf_formats: Vec<DmaBufFormatInfo>,
    pub dmabuf_device_bytes: usize,
    pub stopped: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DmaBufFormatInfo {
    pub fourcc: String,
    pub raw_fourcc: u32,
    pub modifier_count: usize,
    pub modifiers_hex: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WaylandCaptureReport {
    pub has_image_copy_capture: bool,
    pub has_output_source_manager: bool,
    pub has_linux_dmabuf: bool,
    pub has_hyprland_workspace_source: bool,
    pub has_hyprland_toplevel_mapping: bool,
    pub outputs: Vec<OutputProbeReport>,
}

struct OutputEntry {
    output: wl_output::WlOutput,
    name: Option<String>,
}

struct ProbeState {
    outputs: HashMap<u32, OutputEntry>,
    buffer_size: (u32, u32),
    shm_formats: Vec<String>,
    dmabuf_formats: Vec<DmaBufFormatInfo>,
    dmabuf_device_bytes: usize,
    session_done: bool,
    session_stopped: bool,
    frame_ready: bool,
    frame_failed: Option<String>,
    last_presentation_ns: Option<u64>,
}

impl ProbeState {
    fn reset_session(&mut self) {
        self.buffer_size = (0, 0);
        self.shm_formats.clear();
        self.dmabuf_formats.clear();
        self.dmabuf_device_bytes = 0;
        self.session_done = false;
        self.session_stopped = false;
        self.frame_ready = false;
        self.frame_failed = None;
        self.last_presentation_ns = None;
    }
}

fn fourcc_to_string(f: u32) -> String {
    let bytes = f.to_le_bytes();
    bytes
        .iter()
        .map(|&b| {
            if b.is_ascii_graphic() || b == b' ' {
                b as char
            } else {
                '?'
            }
        })
        .collect()
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for ProbeState {
    fn event(
        _: &mut Self,
        _: &wl_registry::WlRegistry,
        _: wl_registry::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wl_output::WlOutput, u32> for ProbeState {
    fn event(
        state: &mut Self,
        _: &wl_output::WlOutput,
        event: wl_output::Event,
        global_name: &u32,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wl_output::Event::Name { name } = event {
            if let Some(entry) = state.outputs.get_mut(global_name) {
                entry.name = Some(name);
            }
        }
    }
}

impl Dispatch<wl_shm::WlShm, ()> for ProbeState {
    fn event(
        _: &mut Self,
        _: &wl_shm::WlShm,
        _: wl_shm::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ZwpLinuxDmabufV1, ()> for ProbeState {
    fn event(
        _: &mut Self,
        _: &ZwpLinuxDmabufV1,
        _: wayland_protocols::wp::linux_dmabuf::zv1::client::zwp_linux_dmabuf_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ExtOutputImageCaptureSourceManagerV1, ()> for ProbeState {
    fn event(
        _: &mut Self,
        _: &ExtOutputImageCaptureSourceManagerV1,
        _: wayland_protocols::ext::image_capture_source::v1::client::ext_output_image_capture_source_manager_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ExtImageCaptureSourceV1, ()> for ProbeState {
    fn event(
        _: &mut Self,
        _: &ExtImageCaptureSourceV1,
        _: wayland_protocols::ext::image_capture_source::v1::client::ext_image_capture_source_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ExtImageCopyCaptureManagerV1, ()> for ProbeState {
    fn event(
        _: &mut Self,
        _: &ExtImageCopyCaptureManagerV1,
        _: ext_image_copy_capture_manager_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ExtImageCopyCaptureSessionV1, ()> for ProbeState {
    fn event(
        state: &mut Self,
        _: &ExtImageCopyCaptureSessionV1,
        event: ext_image_copy_capture_session_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            ext_image_copy_capture_session_v1::Event::BufferSize { width, height } => {
                state.buffer_size = (width, height);
            }
            ext_image_copy_capture_session_v1::Event::ShmFormat { format } => {
                let label = match format {
                    WEnum::Value(f) => format!("{f:?}"),
                    WEnum::Unknown(raw) => format!("0x{raw:08x}"),
                };
                state.shm_formats.push(label);
            }
            ext_image_copy_capture_session_v1::Event::DmabufDevice { device } => {
                state.dmabuf_device_bytes = device.len();
            }
            ext_image_copy_capture_session_v1::Event::DmabufFormat { format, modifiers } => {
                let mut mods = Vec::new();
                for &arr in modifiers.as_chunks::<8>().0 {
                    let m = u64::from_ne_bytes(arr);
                    mods.push(format!("0x{m:016x}"));
                }
                state.dmabuf_formats.push(DmaBufFormatInfo {
                    fourcc: fourcc_to_string(format),
                    raw_fourcc: format,
                    modifier_count: mods.len(),
                    modifiers_hex: mods,
                });
            }
            ext_image_copy_capture_session_v1::Event::Done => {
                state.session_done = true;
            }
            ext_image_copy_capture_session_v1::Event::Stopped => {
                state.session_stopped = true;
            }
            _ => {}
        }
    }
}

impl Dispatch<ExtImageCopyCaptureFrameV1, ()> for ProbeState {
    fn event(
        state: &mut Self,
        _: &ExtImageCopyCaptureFrameV1,
        event: ext_image_copy_capture_frame_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            ext_image_copy_capture_frame_v1::Event::PresentationTime {
                tv_sec_hi,
                tv_sec_lo,
                tv_nsec,
            } => {
                let sec = ((tv_sec_hi as u64) << 32) | (tv_sec_lo as u64);
                state.last_presentation_ns = Some(
                    sec.saturating_mul(1_000_000_000)
                        .saturating_add(tv_nsec as u64),
                );
            }
            ext_image_copy_capture_frame_v1::Event::Ready => {
                state.frame_ready = true;
            }
            ext_image_copy_capture_frame_v1::Event::Failed { reason } => {
                state.frame_failed = Some(format!("{reason:?}"));
            }
            _ => {}
        }
    }
}

pub fn probe_wayland_capture() -> Result<WaylandCaptureReport> {
    let conn = Connection::connect_to_env().context("failed to connect to Wayland display")?;
    let (globals, mut queue) =
        registry_queue_init::<ProbeState>(&conn).context("failed to init Wayland registry")?;
    let qh = queue.handle();

    let mut has_image_copy_capture = false;
    let mut has_output_source_manager = false;
    let mut has_linux_dmabuf = false;
    let mut has_hyprland_workspace_source = false;
    let mut has_hyprland_toplevel_mapping = false;

    let mut state = ProbeState {
        outputs: HashMap::new(),
        buffer_size: (0, 0),
        shm_formats: Vec::new(),
        dmabuf_formats: Vec::new(),
        dmabuf_device_bytes: 0,
        session_done: false,
        session_stopped: false,
        frame_ready: false,
        frame_failed: None,
        last_presentation_ns: None,
    };

    let registry = globals.registry();
    globals.contents().with_list(|list| {
        for g in list {
            match g.interface.as_str() {
                "ext_image_copy_capture_manager_v1" => has_image_copy_capture = true,
                "ext_output_image_capture_source_manager_v1" => has_output_source_manager = true,
                "zwp_linux_dmabuf_v1" => has_linux_dmabuf = true,
                "hyprland_workspace_image_capture_source_manager_v1" => {
                    has_hyprland_workspace_source = true;
                }
                "hyprland_toplevel_mapping_manager_v1" => has_hyprland_toplevel_mapping = true,
                "wl_output" => {
                    let ver = g.version.min(4);
                    let out: wl_output::WlOutput = registry.bind(g.name, ver, &qh, g.name);
                    state.outputs.insert(
                        g.name,
                        OutputEntry {
                            output: out,
                            name: None,
                        },
                    );
                }
                _ => {}
            }
        }
    });

    queue
        .roundtrip(&mut state)
        .context("Wayland roundtrip for wl_output names failed")?;

    let mut reports = Vec::new();
    if has_image_copy_capture && has_output_source_manager {
        let capture_mgr: ExtImageCopyCaptureManagerV1 = globals
            .bind(&qh, 1..=1, ())
            .context("bind ext_image_copy_capture_manager_v1")?;
        let source_mgr: ExtOutputImageCaptureSourceManagerV1 = globals
            .bind(&qh, 1..=1, ())
            .context("bind ext_output_image_capture_source_manager_v1")?;

        let mut output_keys: Vec<u32> = state.outputs.keys().copied().collect();
        output_keys.sort_unstable();

        for key in output_keys {
            let Some(entry) = state.outputs.get(&key) else {
                continue;
            };
            let output_name = entry
                .name
                .clone()
                .unwrap_or_else(|| format!("wl_output-{key}"));
            let output_obj = entry.output.clone();

            state.reset_session();
            let source = source_mgr.create_source(&output_obj, &qh, ());
            let session = capture_mgr.create_session(
                &source,
                ext_image_copy_capture_manager_v1::Options::empty(),
                &qh,
                (),
            );

            let deadline = Instant::now() + Duration::from_secs(2);
            while !state.session_done && !state.session_stopped && Instant::now() < deadline {
                queue
                    .roundtrip(&mut state)
                    .context("Wayland roundtrip for capture constraints")?;
            }

            reports.push(OutputProbeReport {
                output_name,
                buffer_size: state.buffer_size,
                shm_formats: state.shm_formats.clone(),
                dmabuf_formats: state.dmabuf_formats.clone(),
                dmabuf_device_bytes: state.dmabuf_device_bytes,
                stopped: state.session_stopped,
            });

            session.destroy();
            source.destroy();
            queue.roundtrip(&mut state)?;
        }
    } else {
        bail!("Compositor lacks ext_image_copy_capture_manager_v1 or output source manager");
    }

    Ok(WaylandCaptureReport {
        has_image_copy_capture,
        has_output_source_manager,
        has_linux_dmabuf,
        has_hyprland_workspace_source,
        has_hyprland_toplevel_mapping,
        outputs: reports,
    })
}
