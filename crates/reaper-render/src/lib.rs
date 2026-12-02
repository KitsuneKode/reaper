use anyhow::{anyhow, ensure, Context, Result};
use bytemuck::{Pod, Zeroable};
use reaper_core::{project::WebcamConfig, telemetry::KeystrokeEvent};
use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::sync::mpsc;

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct CompositorUniforms {
    pub out_size: [f32; 2],
    pub _pad0: [f32; 2],
    pub frame_rect: [f32; 4],
    pub cam_params: [f32; 4],
    pub vel_params: [f32; 4],
    pub cursor_params: [f32; 4],
    pub cursor_fx: [f32; 4],
    pub backdrop_params: [f32; 4],
    pub shadow_params: [f32; 4],
    pub color_a: [f32; 4],
    pub color_b: [f32; 4],
    pub color_c: [f32; 4],
    pub webcam_rect: [f32; 4],
    pub webcam_flags: [f32; 4],
    pub webcam_crop: [f32; 4],
    pub hud_rect: [f32; 4],
    pub hud_alpha: f32,
    pub scene_alpha: f32,
    pub browser_bar_height: f32,
    pub _pad1: f32,
}

/// How the area around the frame is painted, as `paintBackdrop` in `src/editor/composite.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum BackdropKind {
    #[default]
    Gradient,
    Solid,
    Transparent,
}

impl BackdropKind {
    /// `"solid"` and `"transparent"` are their own kinds; `"gradient"`, `"mesh"` and
    /// anything else paint the three-stop gradient, as the preview does.
    pub fn parse(kind: &str) -> Self {
        match kind {
            "solid" => Self::Solid,
            "transparent" => Self::Transparent,
            _ => Self::Gradient,
        }
    }

    fn uniform(self) -> f32 {
        match self {
            Self::Gradient => 0.0,
            Self::Solid => 1.0,
            Self::Transparent => 2.0,
        }
    }
}

/// Camera motion across one output frame, from a per-source-second velocity.
/// At `speed` 2 an output frame covers twice the source time, so the streak doubles.
pub fn per_output_frame(per_source_second: f64, speed: f64, fps: u32) -> f32 {
    (per_source_second * speed / f64::from(fps.max(1))) as f32
}

#[derive(Debug, Clone)]
pub struct FrameRenderParams<'a> {
    pub padding: f32,
    pub content_size: Option<[f32; 2]>,
    pub browser_bar: bool,
    pub radius: f32,
    /// Frame shadow strength (0 is none): opacity `0.18 + 0.5 s`, blur `64 s` px, drop `22 s` px.
    pub shadow: f32,
    pub backdrop_kind: BackdropKind,
    pub halftone: bool,
    pub grad_angle_deg: f32,
    pub color_a: [f32; 3],
    pub color_b: [f32; 3],
    pub color_c: [f32; 3],
    pub scale: f32,
    pub center_x: f32,
    pub center_y: f32,
    /// Camera centre and scale change over one output frame (see [`per_output_frame`]).
    pub vel_x_uv: f32,
    pub vel_y_uv: f32,
    pub vel_scale: f32,
    pub cursor_x: f32,
    pub cursor_y: f32,
    pub cursor_scale: f32,
    pub cursor_click_scale: f32,
    pub cursor_opacity: f32,
    pub draw_cursor: bool,
    pub ripple_progress: Option<f32>,
    pub frame_index: u32,
    pub scene_alpha: f32,
    pub webcam: Option<WebcamFrame<'a>>,
    pub hud: Option<ActiveKeystroke<'a>>,
}

pub const BROWSER_BAR_RATIO: f32 = 0.026;

pub fn browser_bar_height(width: f32) -> f32 {
    (width * BROWSER_BAR_RATIO).round()
}

#[derive(Debug, Clone, Copy)]
pub struct RgbaFrame<'a> {
    pub pixels: &'a [u8],
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct WebcamFrame<'a> {
    pub image: RgbaFrame<'a>,
    pub config: &'a WebcamConfig,
}

fn webcam_rect(config: &WebcamConfig, width: f32, height: f32, zoom: f32) -> [f32; 4] {
    let full = (height * config.size.clamp(0.1, 0.36) as f32).round();
    let size = if config.auto_shrink_on_zoom && zoom > 1.02 {
        full * (1.0 - 0.32 * ((zoom - 1.0) / 0.85).min(1.0))
    } else {
        full
    };
    let anchor = |fraction: f64, extent: f32| {
        let start = (fraction as f32 * extent - full / 2.0)
            .min(extent - full - 8.0)
            .max(8.0);
        if start + full / 2.0 > extent / 2.0 {
            start + full - size
        } else {
            start
        }
    };
    let radius = match config.shape.as_str() {
        "circle" => 0.5,
        "squircle" => 0.28,
        _ => 0.14,
    };
    [
        anchor(config.x, width),
        anchor(config.y, height),
        size,
        size * radius,
    ]
}

#[derive(Debug, Clone, Copy)]
pub struct ActiveKeystroke<'a> {
    pub label: &'a str,
    pub alpha: f32,
}

pub fn active_keystroke(events: &[KeystrokeEvent], source_ms: f64) -> Option<ActiveKeystroke<'_>> {
    // Capture stores events in source-time order, including simultaneous keys.
    let end = events.partition_point(|e| e.t_ms as f64 <= source_ms);
    let event = events[..end].last()?;
    let age = source_ms - event.t_ms as f64;
    if !(0.0..1400.0).contains(&age) || event.label.is_empty() {
        return None;
    }
    let fade = (age / 140.0).min((1400.0 - age) / 240.0).clamp(0.0, 1.0);
    Some(ActiveKeystroke {
        label: &event.label,
        alpha: (fade * fade * (3.0 - 2.0 * fade)) as f32,
    })
}

pub fn parse_hex_rgb(hex: &str) -> [f32; 3] {
    let s = hex.trim().trim_start_matches('#');
    if s.len() != 6 {
        return [0.1, 0.1, 0.12];
    }
    let r = u8::from_str_radix(&s[0..2], 16).unwrap_or(24) as f32 / 255.0;
    let g = u8::from_str_radix(&s[2..4], 16).unwrap_or(24) as f32 / 255.0;
    let b = u8::from_str_radix(&s[4..6], 16).unwrap_or(28) as f32 / 255.0;
    [r, g, b]
}

// Five-column keycap glyphs. Each row is a bitmask, leftmost ink at bit four.
fn keycap_glyph(ch: char) -> [u8; 7] {
    match ch {
        'A' => [14, 17, 17, 31, 17, 17, 17],
        'B' => [30, 17, 17, 30, 17, 17, 30],
        'C' => [14, 17, 16, 16, 16, 17, 14],
        'D' => [30, 17, 17, 17, 17, 17, 30],
        'E' => [31, 16, 16, 30, 16, 16, 31],
        'F' => [31, 16, 16, 30, 16, 16, 16],
        'G' => [14, 17, 16, 23, 17, 17, 15],
        'H' => [17, 17, 17, 31, 17, 17, 17],
        'I' => [14, 4, 4, 4, 4, 4, 14],
        'J' => [7, 2, 2, 2, 2, 18, 12],
        'K' => [17, 18, 20, 24, 20, 18, 17],
        'L' => [16, 16, 16, 16, 16, 16, 31],
        'M' => [17, 27, 21, 21, 17, 17, 17],
        'N' => [17, 25, 25, 21, 19, 19, 17],
        'O' => [14, 17, 17, 17, 17, 17, 14],
        'P' => [30, 17, 17, 30, 16, 16, 16],
        'Q' => [14, 17, 17, 17, 21, 18, 13],
        'R' => [30, 17, 17, 30, 20, 18, 17],
        'S' => [15, 16, 16, 14, 1, 1, 30],
        'T' => [31, 4, 4, 4, 4, 4, 4],
        'U' => [17, 17, 17, 17, 17, 17, 14],
        'V' => [17, 17, 17, 17, 17, 10, 4],
        'W' => [17, 17, 17, 21, 21, 27, 17],
        'X' => [17, 17, 10, 4, 10, 17, 17],
        'Y' => [17, 17, 10, 4, 4, 4, 4],
        'Z' => [31, 1, 2, 4, 8, 16, 31],
        'a' => [0, 0, 14, 1, 15, 17, 15],
        'b' => [16, 16, 22, 25, 17, 17, 30],
        'c' => [0, 0, 14, 17, 16, 17, 14],
        'd' => [1, 1, 13, 19, 17, 17, 15],
        'e' => [0, 0, 14, 17, 31, 16, 14],
        'f' => [6, 9, 8, 28, 8, 8, 8],
        'g' => [0, 0, 15, 17, 15, 1, 14],
        'h' => [16, 16, 22, 25, 17, 17, 17],
        'i' => [4, 0, 12, 4, 4, 4, 14],
        'j' => [2, 0, 6, 2, 2, 18, 12],
        'k' => [16, 16, 18, 20, 24, 20, 18],
        'l' => [12, 4, 4, 4, 4, 4, 14],
        'm' => [0, 0, 26, 21, 21, 21, 21],
        'n' => [0, 0, 22, 25, 17, 17, 17],
        'o' => [0, 0, 14, 17, 17, 17, 14],
        'p' => [0, 0, 30, 17, 30, 16, 16],
        'q' => [0, 0, 15, 17, 15, 1, 1],
        'r' => [0, 0, 22, 25, 16, 16, 16],
        's' => [0, 0, 15, 16, 14, 1, 30],
        't' => [8, 8, 28, 8, 8, 9, 6],
        'u' => [0, 0, 17, 17, 17, 19, 13],
        'v' => [0, 0, 17, 17, 17, 10, 4],
        'w' => [0, 0, 17, 17, 21, 21, 10],
        'x' => [0, 0, 17, 10, 4, 10, 17],
        'y' => [0, 0, 17, 17, 15, 1, 14],
        'z' => [0, 0, 31, 2, 4, 8, 31],
        '0' => [14, 17, 19, 21, 25, 17, 14],
        '1' => [4, 12, 4, 4, 4, 4, 14],
        '2' => [14, 17, 1, 2, 4, 8, 31],
        '3' => [30, 1, 1, 14, 1, 1, 30],
        '4' => [2, 6, 10, 18, 31, 2, 2],
        '5' => [31, 16, 16, 30, 1, 1, 30],
        '6' => [6, 8, 16, 30, 17, 17, 14],
        '7' => [31, 1, 2, 4, 8, 8, 8],
        '8' => [14, 17, 17, 14, 17, 17, 14],
        '9' => [14, 17, 17, 15, 1, 2, 12],
        '+' => [0, 4, 4, 31, 4, 4, 0],
        '-' => [0, 0, 0, 31, 0, 0, 0],
        '=' => [0, 0, 31, 0, 31, 0, 0],
        '_' => [0, 0, 0, 0, 0, 0, 31],
        '!' => [4, 4, 4, 4, 4, 0, 4],
        '@' => [14, 17, 23, 21, 23, 16, 14],
        '#' => [10, 10, 31, 10, 31, 10, 10],
        '$' => [4, 15, 20, 14, 5, 30, 4],
        '%' => [25, 25, 2, 4, 8, 19, 19],
        '^' => [4, 10, 17, 0, 0, 0, 0],
        '&' => [12, 18, 20, 8, 21, 18, 13],
        '*' => [0, 21, 14, 31, 14, 21, 0],
        '(' => [2, 4, 8, 8, 8, 4, 2],
        ')' => [8, 4, 2, 2, 2, 4, 8],
        '[' => [14, 8, 8, 8, 8, 8, 14],
        ']' => [14, 2, 2, 2, 2, 2, 14],
        '{' => [6, 8, 8, 16, 8, 8, 6],
        '}' => [12, 2, 2, 1, 2, 2, 12],
        '<' => [1, 2, 4, 8, 4, 2, 1],
        '>' => [16, 8, 4, 2, 4, 8, 16],
        '/' => [1, 2, 2, 4, 8, 8, 16],
        '\\' => [16, 8, 8, 4, 2, 2, 1],
        '|' => [4; 7],
        '~' => [0, 0, 8, 21, 2, 0, 0],
        ':' => [0, 4, 4, 0, 4, 4, 0],
        ';' => [0, 4, 4, 0, 4, 4, 8],
        '.' => [0, 0, 0, 0, 0, 4, 4],
        ',' => [0, 0, 0, 0, 0, 4, 8],
        '"' => [10, 10, 10, 0, 0, 0, 0],
        '\'' => [4, 4, 8, 0, 0, 0, 0],
        '\u{60}' => [8, 4, 0, 0, 0, 0, 0],
        ' ' => [0; 7],
        _ => [14, 17, 1, 2, 4, 0, 4],
    }
}

fn rasterize_pill(label: &str, font_px: u32, max_width: u32) -> (u32, u32, Vec<u8>) {
    let font = font_px as f32;
    let cell = font / 9.0;
    let glyphs: Vec<_> = label
        .chars()
        .take((max_width as f32 / cell).ceil() as usize)
        .map(|ch| {
            let rows = keycap_glyph(ch);
            let bits = rows.iter().fold(0, |mask, row| mask | row);
            let (left, cols) = if bits == 0 {
                (0, 3)
            } else {
                let left = bits.leading_zeros() - 3;
                (left, 5 - left - bits.trailing_zeros())
            };
            (rows, left, cols)
        })
        .collect();
    let advance = glyphs
        .iter()
        .map(|g| g.2 + 1)
        .sum::<u32>()
        .saturating_sub(1) as f32
        * cell;
    let w = ((advance + 1.6 * font).ceil() as u32).clamp(1, max_width);
    let h = 2 * font_px;
    let radius = h as f32 / 2.0;
    let mut pixels = vec![0; w as usize * h as usize * 4];
    for (i, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = (i % w as usize) as f32 + 0.5;
        let y = (i / w as usize) as f32 + 0.5;
        let cap_dx = ((x - w as f32 / 2.0).abs() - (w as f32 / 2.0 - radius).max(0.0)).max(0.0);
        let dist = cap_dx.hypot(y - radius) - radius;
        let coverage = (0.5 - dist).clamp(0.0, 1.0);
        let fill = coverage * 0.88;
        let rim = (coverage - (-0.5 - dist).clamp(0.0, 1.0)) * 0.16;
        for (dst, channel) in pixel.iter_mut().zip([12.0, 12.0, 14.0, 255.0]) {
            *dst = (channel * fill * (1.0 - rim) + 255.0 * rim).round() as u8;
        }
    }

    // Integrate the exact area of each ink cell in each pixel before compositing text.
    let mut ink = vec![0.0_f32; w as usize * h as usize];
    let mut pen = (w as f32 - advance) / 2.0;
    let top = radius + 1.0 - 3.5 * cell;
    for (rows, left, cols) in glyphs {
        for (row, mask) in rows.iter().enumerate() {
            for col in 0..cols {
                if mask & (16 >> (left + col)) == 0 {
                    continue;
                }
                let x0 = pen + col as f32 * cell;
                let y0 = top + row as f32 * cell;
                for y in (y0.floor() as u32)..((y0 + cell).ceil() as u32).min(h) {
                    let dy = (y0 + cell).min(y as f32 + 1.0) - y0.max(y as f32);
                    for x in (x0.floor() as u32)..((x0 + cell).ceil() as u32).min(w) {
                        let dx = (x0 + cell).min(x as f32 + 1.0) - x0.max(x as f32);
                        ink[(y * w + x) as usize] += dx * dy;
                    }
                }
            }
        }
        pen += (cols + 1) as f32 * cell;
    }
    for (pixel, coverage) in pixels.as_chunks_mut::<4>().0.iter_mut().zip(ink) {
        let a = coverage.clamp(0.0, 1.0);
        for (dst, channel) in pixel.iter_mut().zip([250.0, 250.0, 250.0, 255.0]) {
            *dst = (f32::from(*dst) * (1.0 - a) + channel * a).round() as u8;
        }
    }
    (w, h, pixels)
}

fn sampled_texture(device: &wgpu::Device, width: u32, height: u32) -> wgpu::TextureView {
    device
        .create_texture(&wgpu::TextureDescriptor {
            label: Some("reaper-rgba"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        })
        .create_view(&wgpu::TextureViewDescriptor::default())
}

fn upload_frame(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    view: &mut wgpu::TextureView,
    frame: RgbaFrame<'_>,
) -> Result<()> {
    let RgbaFrame {
        width,
        height,
        pixels,
    } = frame;
    let max = device.limits().max_texture_dimension_2d;
    ensure!(
        (1..=max).contains(&width) && (1..=max).contains(&height),
        "unsupported RGBA dimensions {width}x{height}"
    );
    ensure!(
        pixels.len() as u64 == u64::from(width) * u64::from(height) * 4,
        "incomplete RGBA frame"
    );
    if view.texture().width() != width || view.texture().height() != height {
        *view = sampled_texture(device, width, height);
    }
    queue.write_texture(
        view.texture().as_image_copy(),
        pixels,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(width * 4),
            rows_per_image: Some(height),
        },
        view.texture().size(),
    );
    Ok(())
}

struct PendingReadback {
    slot: usize,
    submitted: wgpu::SubmissionIndex,
    mapped: mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>,
}

struct FrameBindings {
    screen: wgpu::TextureView,
    webcam: wgpu::TextureView,
    hud: wgpu::TextureView,
    bind_group: wgpu::BindGroup,
}

/// Short-lived wgpu Vulkan compositor. Allocates GPU resources only for the
/// lifetime of an export job and releases 100% of VRAM on Drop.
pub struct GpuCompositor {
    device: wgpu::Device,
    queue: wgpu::Queue,
    pipeline: wgpu::RenderPipeline,
    bind_group_layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    uniform_buf: wgpu::Buffer,
    out_width: u32,
    out_height: u32,
    target_tex: wgpu::Texture,
    target_view: wgpu::TextureView,
    readback_bufs: [wgpu::Buffer; 2],
    pending: VecDeque<PendingReadback>,
    next_slot: usize,
    bindings: Option<FrameBindings>,
    padded_bytes_per_row: u32,
    adapter_name: String,
    dummy: wgpu::TextureView,
    screen: wgpu::TextureView,
    webcam: wgpu::TextureView,
    hud_font_px: u32,
    hud_cache: HashMap<String, wgpu::TextureView>,
}

impl GpuCompositor {
    pub fn new(out_width: u32, out_height: u32) -> Result<Self> {
        pollster::block_on(Self::new_async(out_width, out_height))
    }

    async fn new_async(out_width: u32, out_height: u32) -> Result<Self> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: None,
                force_fallback_adapter: false,
                ..Default::default()
            })
            .await
            .map_err(|e| anyhow!("no Vulkan GPU adapter found: {e}"))?;
        let adapter_name = adapter.get_info().name.clone();

        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("reaper-render-device"),
                ..Default::default()
            })
            .await
            .map_err(|e| anyhow!("request_device failed: {e}"))?;

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("reaper-compositor-wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("compositor.wgsl").into()),
        });

        let texture_binding = |binding| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("reaper-compositor-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                texture_binding(1),
                texture_binding(3),
                texture_binding(4),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("reaper-compositor-pl"),
            bind_group_layouts: &[Some(&bind_group_layout)],
            immediate_size: 0,
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("reaper-compositor-pipeline"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba8Unorm,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("reaper-frame-sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("reaper-uniforms"),
            size: std::mem::size_of::<CompositorUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let target_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("reaper-output-target"),
            size: wgpu::Extent3d {
                width: out_width,
                height: out_height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });

        let unpadded = out_width * 4;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_bytes_per_row = unpadded.div_ceil(align) * align;
        let readback_bufs = std::array::from_fn(|_| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("reaper-readback"),
                size: (padded_bytes_per_row as u64) * (out_height as u64),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            })
        });
        let target_view = target_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let dummy = sampled_texture(&device, 1, 1);
        Ok(Self {
            screen: sampled_texture(&device, 1, 1),
            webcam: sampled_texture(&device, 1, 1),
            dummy,
            hud_font_px: 0,
            hud_cache: HashMap::new(),
            device,
            queue,
            pipeline,
            bind_group_layout,
            sampler,
            uniform_buf,
            out_width,
            out_height,
            target_tex,
            target_view,
            readback_bufs,
            pending: VecDeque::with_capacity(2),
            next_slot: 0,
            bindings: None,
            padded_bytes_per_row,
            adapter_name,
        })
    }

    pub fn adapter_name(&self) -> &str {
        &self.adapter_name
    }

    pub fn render_frame_rgba(
        &mut self,
        src_rgba: &[u8],
        src_width: u32,
        src_height: u32,
        params: &FrameRenderParams<'_>,
    ) -> Result<Vec<u8>> {
        ensure!(
            self.pending.is_empty(),
            "GPU readback queue already has pending frames"
        );
        self.submit_frame_rgba(src_rgba, src_width, src_height, params)?;
        let mut out = Vec::with_capacity(self.out_width as usize * self.out_height as usize * 4);
        self.read_frame_rgba(&mut out)?;
        Ok(out)
    }

    pub fn submit_frame_rgba(
        &mut self,
        src_rgba: &[u8],
        src_width: u32,
        src_height: u32,
        params: &FrameRenderParams<'_>,
    ) -> Result<()> {
        ensure!(
            self.pending.len() < self.readback_bufs.len(),
            "GPU readback queue is full"
        );
        upload_frame(
            &self.device,
            &self.queue,
            &mut self.screen,
            RgbaFrame {
                pixels: src_rgba,
                width: src_width,
                height: src_height,
            },
        )?;
        let webcam = params.webcam.filter(|cam| cam.config.enabled);
        let mut rect = [0.0; 4];
        let mut flags = [0.0; 4];
        let mut crop = [0.0; 4];
        if let Some(camera) = webcam {
            upload_frame(&self.device, &self.queue, &mut self.webcam, camera.image)?;
            let cfg = camera.config;
            rect = webcam_rect(
                cfg,
                self.out_width as f32,
                self.out_height as f32,
                params.scale,
            );
            flags = [
                1.0,
                u8::from(cfg.mirror) as f32,
                u8::from(cfg.border) as f32,
                cfg.crop_zoom.clamp(1.0, 2.5) as f32,
            ];
            crop = [
                cfg.crop_x.clamp(-0.5, 0.5) as f32,
                cfg.crop_y.clamp(-0.5, 0.5) as f32,
                0.4,
                0.0,
            ];
        }
        let pad = params.padding.max(0.0);
        let [fw, mut fh] = params.content_size.unwrap_or([
            (self.out_width as f32 - pad * 2.0).max(2.0),
            (self.out_height as f32 - pad * 2.0).max(2.0),
        ]);
        let bar = if params.browser_bar {
            browser_bar_height(fw)
        } else {
            0.0
        };
        if params.content_size.is_none() {
            fh = (fh - bar).max(2.0);
        }
        let fx = ((self.out_width as f32 - fw) * 0.5).round();
        let fy = ((self.out_height as f32 - fh - bar) * 0.5).round() + bar;
        let unit = fh / 1080.0;
        let font_px = (22.0 * unit).round().max(1.0) as u32;
        if font_px != self.hud_font_px {
            self.hud_font_px = font_px;
            self.hud_cache.clear();
        }
        let mut hud_view = &self.dummy;
        let mut hud_rect = [0.0; 4];
        let mut hud_alpha = 0.0;
        if let Some(hud) = params.hud.filter(|h| h.alpha > 0.0 && !h.label.is_empty()) {
            if !self.hud_cache.contains_key(hud.label) {
                let (w, h, pixels) = rasterize_pill(hud.label, font_px, self.out_width);
                let mut view = self.dummy.clone();
                upload_frame(
                    &self.device,
                    &self.queue,
                    &mut view,
                    RgbaFrame {
                        pixels: &pixels,
                        width: w,
                        height: h,
                    },
                )?;
                self.hud_cache.insert(hud.label.to_owned(), view);
            }
            if let Some(view) = self.hud_cache.get(hud.label) {
                let w = view.texture().width() as f32;
                let h = view.texture().height() as f32;
                hud_view = view;
                hud_rect = [fx + (fw - w) / 2.0, fy + fh - h - 36.0 * unit, w, h];
                hud_alpha = hud.alpha.clamp(0.0, 1.0);
            }
        }
        let uniforms = CompositorUniforms {
            out_size: [self.out_width as f32, self.out_height as f32],
            _pad0: [0.0, 0.0],
            webcam_rect: rect,
            webcam_flags: flags,
            webcam_crop: crop,
            hud_rect,
            hud_alpha,
            scene_alpha: params.scene_alpha.clamp(0.0, 1.0),
            browser_bar_height: bar,
            _pad1: 0.0,
            frame_rect: [fx, fy, fw, fh],
            cam_params: [
                params.scale,
                params.center_x,
                params.center_y,
                params.radius.max(0.0).min(fw.min(fh) / 2.0),
            ],
            vel_params: [params.vel_x_uv, params.vel_y_uv, params.vel_scale, 0.0],
            cursor_params: [
                params.cursor_x,
                params.cursor_y,
                params.cursor_scale,
                if params.draw_cursor { 1.0 } else { 0.0 },
            ],
            cursor_fx: [
                params.cursor_click_scale.max(0.0),
                params.cursor_opacity.clamp(0.0, 1.0),
                params.ripple_progress.unwrap_or(-1.0),
                0.0,
            ],
            backdrop_params: [
                params.backdrop_kind.uniform(),
                if params.halftone { 1.0 } else { 0.0 },
                (params.grad_angle_deg - 90.0).to_radians(),
                params.frame_index as f32,
            ],
            shadow_params: {
                let s = params.shadow.max(0.0);
                if s > 0.0 {
                    [0.18 + s * 0.5, s * 32.0, s * 22.0, 0.0]
                } else {
                    [0.0; 4]
                }
            },
            color_a: [params.color_a[0], params.color_a[1], params.color_a[2], 1.0],
            color_b: [params.color_b[0], params.color_b[1], params.color_b[2], 1.0],
            color_c: [params.color_c[0], params.color_c[1], params.color_c[2], 1.0],
        };
        self.queue
            .write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&uniforms));

        let webcam_view = if webcam.is_some() {
            &self.webcam
        } else {
            &self.dummy
        };
        if self.bindings.as_ref().is_none_or(|bindings| {
            bindings.screen != self.screen
                || bindings.webcam != *webcam_view
                || bindings.hud != *hud_view
        }) {
            let bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("reaper-compositor-bg"),
                layout: &self.bind_group_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.uniform_buf.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&self.screen),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(webcam_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(hud_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                ],
            });

            self.bindings = Some(FrameBindings {
                screen: self.screen.clone(),
                webcam: webcam_view.clone(),
                hud: hud_view.clone(),
                bind_group,
            });
        }
        let bindings = self
            .bindings
            .as_ref()
            .context("missing compositor bindings")?;
        let slot = self.next_slot;
        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("reaper-compositor-enc"),
            });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("reaper-compositor-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.target_view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &bindings.bind_group, &[]);
            pass.draw(0..3, 0..1);
        }

        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &self.target_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &self.readback_bufs[slot],
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.padded_bytes_per_row),
                    rows_per_image: Some(self.out_height),
                },
            },
            wgpu::Extent3d {
                width: self.out_width,
                height: self.out_height,
                depth_or_array_layers: 1,
            },
        );
        let submitted = self.queue.submit(Some(encoder.finish()));

        let (tx, mapped) = mpsc::channel();
        self.readback_bufs[slot]
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                let _ = tx.send(result);
            });
        self.pending.push_back(PendingReadback {
            slot,
            submitted,
            mapped,
        });
        self.next_slot = (slot + 1) % self.readback_bufs.len();
        Ok(())
    }

    pub fn read_frame_rgba(&mut self, mut out: impl Write) -> Result<bool> {
        let Some(pending) = self.pending.pop_front() else {
            return Ok(false);
        };
        let buffer = &self.readback_bufs[pending.slot];
        let result = (|| -> Result<()> {
            self.device
                .poll(wgpu::PollType::Wait {
                    submission_index: Some(pending.submitted),
                    timeout: None,
                })
                .context("waiting for GPU readback")?;
            pending
                .mapped
                .recv()
                .context("gpu readback channel closed")?
                .map_err(|e| anyhow!("gpu map_async failed: {e:?}"))?;
            let mapped = buffer
                .slice(..)
                .get_mapped_range()
                .map_err(|e| anyhow!("gpu get_mapped_range failed: {e:?}"))?;
            let row_bytes = self.out_width as usize * 4;
            let stride = self.padded_bytes_per_row as usize;
            if stride == row_bytes {
                out.write_all(&mapped)?;
            } else {
                for row in mapped.chunks_exact(stride) {
                    out.write_all(&row[..row_bytes])?;
                }
            }
            Ok(())
        })();
        buffer.unmap();
        result?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, MutexGuard};

    static GPU_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn gpu_lock() -> MutexGuard<'static, ()> {
        GPU_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn params<'a>() -> FrameRenderParams<'a> {
        FrameRenderParams {
            padding: 36.0,
            content_size: None,
            browser_bar: false,
            radius: 16.0,
            shadow: 0.6,
            backdrop_kind: BackdropKind::Gradient,
            halftone: true,
            grad_angle_deg: 135.0,
            color_a: parse_hex_rgb("#5B8A72"),
            color_b: parse_hex_rgb("#3F6B56"),
            color_c: parse_hex_rgb("#1E382C"),
            scale: 1.5,
            center_x: 0.6,
            center_y: 0.4,
            vel_x_uv: 0.02,
            vel_y_uv: 0.01,
            vel_scale: 0.0,
            cursor_x: 0.6,
            cursor_y: 0.4,
            cursor_scale: 1.2,
            cursor_click_scale: 1.0,
            cursor_opacity: 1.0,
            draw_cursor: true,
            ripple_progress: Some(0.35),
            frame_index: 1,
            scene_alpha: 1.0,
            webcam: None,
            hud: None,
        }
    }

    #[test]
    fn gpu_compositor_renders_valid_frame_on_vulkan_adapter() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(640, 360).expect("Vulkan GPU adapter required");
        assert!(!comp.adapter_name().is_empty());
        let src = vec![200u8; 320 * 180 * 4];
        let params = params();
        let out = comp.render_frame_rgba(&src, 320, 180, &params).unwrap();
        assert_eq!(out.len(), 640 * 360 * 4);
        // Center pixel inside screen frame should be bright (~200), corner pixel should be sage green backdrop
        let center_idx = (180 * 640 + 320) * 4;
        assert!(out[center_idx] > 150);
        let corner_idx = (4 * 640 + 4) * 4;
        assert!(out[corner_idx + 1] > out[corner_idx]); // sage green G > R
    }

    #[test]
    fn webcam_crop_mirror_and_corner_anchor_reach_the_gpu() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(640, 360).unwrap();
        eprintln!("Webcam pixel checks on {}", comp.adapter_name());
        let src = [120, 120, 120, 255];
        let camera: Vec<u8> = (0..160 * 80)
            .flat_map(|i| match i % 160 {
                40..80 => [240, 10, 10, 255],
                80..120 => [10, 240, 10, 255],
                _ => [10, 10, 240, 255],
            })
            .collect();
        let mut cfg = WebcamConfig {
            enabled: true,
            x: 1.0,
            y: 1.0,
            size: 0.25,
            mirror: false,
            ..Default::default()
        };
        let mut draw = |config: &WebcamConfig, scale| {
            let mut p = params();
            p.padding = 0.0;
            p.scale = scale;
            p.webcam = Some(WebcamFrame {
                config,
                image: RgbaFrame {
                    pixels: &camera,
                    width: 160,
                    height: 80,
                },
            });
            comp.render_frame_rgba(&src, 1, 1, &p).unwrap()
        };
        let pixel = |frame: &[u8], x: usize, y: usize| -> [u8; 3] {
            let i: usize = (y * 640 + x) * 4;
            frame[i..i + 3].try_into().unwrap()
        };
        let full = draw(&cfg, 1.0);
        assert_eq!(pixel(&full, 555, 307), [240, 10, 10]);
        assert_eq!(pixel(&full, 618, 307), [10, 240, 10]);
        assert_ne!(pixel(&full, 543, 263), [240, 10, 10]); // circle corner
        assert!(pixel(&full, 587, 354)[0] < 120); // shadow over screen
        assert!(pixel(&full, 631, 307)[0] > 45); // inner white rim
        cfg.border = false;
        cfg.mirror = true;
        let flipped = draw(&cfg, 1.0);
        assert_eq!(pixel(&flipped, 555, 307), [10, 240, 10]);
        assert!(pixel(&flipped, 631, 307)[1] < 12);
        cfg.crop_zoom = 2.0;
        cfg.crop_x = 0.5;
        assert_eq!(pixel(&draw(&cfg, 1.0), 610, 307), [10, 240, 10]);

        cfg.crop_zoom = 1.0;
        cfg.crop_x = 0.0;
        let small = draw(&cfg, 2.0);
        assert_ne!(pixel(&small, 555, 307), [10, 240, 10]);
        assert_eq!(pixel(&small, 630, 321), [240, 10, 10]);
        assert_eq!(pixel(&small, 598, 350), pixel(&flipped, 583, 350));
        cfg.auto_shrink_on_zoom = false;
        assert_eq!(pixel(&draw(&cfg, 2.0), 555, 307), [10, 240, 10]);
    }

    #[test]
    fn transparent_scene_hides_webcam_face_rim_and_shadow() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(320, 180).unwrap();
        let mut p = params();
        p.scene_alpha = 0.0;
        let base = comp.render_frame_rgba(&[80; 4], 1, 1, &p).unwrap();
        let config = WebcamConfig {
            enabled: true,
            ..Default::default()
        };
        p.webcam = Some(WebcamFrame {
            config: &config,
            image: RgbaFrame {
                pixels: &[250, 8, 8, 255],
                width: 1,
                height: 1,
            },
        });
        assert_eq!(comp.render_frame_rgba(&[80; 4], 1, 1, &p).unwrap(), base);
    }

    #[test]
    fn keystroke_timing_uses_latest_source_event() {
        let events = [
            KeystrokeEvent {
                t_ms: 500,
                label: "Enter".into(),
            },
            KeystrokeEvent {
                t_ms: 2200,
                label: "Ctrl + S".into(),
            },
            KeystrokeEvent {
                t_ms: 2200,
                label: "Super + Shift + K".into(),
            },
        ];
        let at = |t| active_keystroke(&events, t);
        assert!(at(499.0).is_none());
        for (t, alpha) in [
            (500.0, 0.0),
            (570.0, 0.5),
            (640.0, 1.0),
            (1660.0, 1.0),
            (1780.0, 0.5),
        ] {
            assert_eq!(at(t).unwrap().alpha, alpha);
        }
        assert!(at(1900.0).is_none());
        assert_eq!(at(2440.0).unwrap().label, "Super + Shift + K");
    }

    #[test]
    fn gpu_hud_draws_cached_text_at_bottom_center_and_fades_out() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(960, 572).unwrap();
        eprintln!("HUD pixel checks on {}", comp.adapter_name());
        let mut p = params();
        p.padding = 16.0;
        let src = [128, 128, 128, 255];
        let off = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        let label = "Ctrl + S";
        p.hud = Some(ActiveKeystroke { label, alpha: 1.0 });
        let on = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        let cached = comp.hud_cache[label].clone();
        let mut bright = 0;
        let mut dark = 0;
        for (i, (a, b)) in on
            .as_chunks::<4>()
            .0
            .iter()
            .zip(off.as_chunks::<4>().0)
            .enumerate()
        {
            if a == b {
                continue;
            }
            let (x, y) = (i % 960, i / 960);
            assert!((440..520).contains(&x) && (516..538).contains(&y));
            bright += usize::from(a[0] > 205);
            dark += usize::from(a[0] < 35);
        }
        assert!(bright > 10 && dark > 200, "bright {bright}, dark {dark}");
        p.hud = Some(ActiveKeystroke { label, alpha: 0.5 });
        let half = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        assert_eq!(comp.hud_cache[label], cached);
        for ((a, b), c) in off.iter().zip(&on).zip(&half) {
            assert!((i16::from(*a) + i16::from(*b) - 2 * i16::from(*c)).abs() <= 2);
        }
        p.hud = Some(ActiveKeystroke { label, alpha: 0.0 });
        assert_eq!(comp.render_frame_rgba(&src, 1, 1, &p).unwrap(), off);
    }

    fn rgb(frame: &[u8], width: usize, x: usize, y: usize) -> [u8; 3] {
        let i = (y * width + x) * 4;
        [frame[i], frame[i + 1], frame[i + 2]]
    }

    fn close(a: [u8; 3], b: [f32; 3], tol: f32) -> bool {
        a.iter()
            .zip(b)
            .all(|(&x, y)| (f32::from(x) - y * 255.0).abs() <= tol)
    }

    fn plain<'a>() -> FrameRenderParams<'a> {
        let mut p = params();
        p.halftone = false;
        p.shadow = 0.0;
        p.scale = 1.0;
        p.center_x = 0.5;
        p.center_y = 0.5;
        p.vel_x_uv = 0.0;
        p.vel_y_uv = 0.0;
        p.ripple_progress = None;
        p.draw_cursor = false;
        p
    }

    fn gradient_at(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        angle_deg: f32,
        p: &FrameRenderParams,
    ) -> [f32; 3] {
        let rad = (angle_deg - 90.0).to_radians();
        let (dx, dy) = (rad.cos(), rad.sin());
        let half = (dx * w).abs() * 0.5 + (dy * h).abs() * 0.5;
        let t = (((x - w / 2.0) * dx + (y - h / 2.0) * dy) / (2.0 * half) + 0.5).clamp(0.0, 1.0);
        let (a, b, f) = if t < 0.52 {
            (p.color_a, p.color_b, t / 0.52)
        } else {
            (p.color_b, p.color_c, (t - 0.52) / 0.48)
        };
        [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * f)
    }

    #[test]
    fn backdrop_honors_kind_and_gradient_vector_in_pixel_space() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(640, 360).unwrap();
        let mut p = plain();
        p.padding = 60.0;
        let src = [128, 128, 128, 255];
        p.backdrop_kind = BackdropKind::Solid;
        let solid = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        assert!(close(rgb(&solid, 640, 2, 2), p.color_a, 0.6));
        assert!(close(rgb(&solid, 640, 637, 357), p.color_a, 0.6));
        p.backdrop_kind = BackdropKind::Transparent;
        let clear = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        assert_eq!(rgb(&clear, 640, 2, 2), [17, 17, 19]);
        p.backdrop_kind = BackdropKind::Gradient;
        p.grad_angle_deg = 120.0;
        let grad = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        for (x, y) in [
            (0, 0),
            (639, 0),
            (320, 20),
            (20, 300),
            (639, 359),
            (600, 180),
        ] {
            let want = gradient_at(x as f32 + 0.5, y as f32 + 0.5, 640.0, 360.0, 120.0, &p);
            let got = rgb(&grad, 640, x, y);
            assert!(close(got, want, 2.0), "({x},{y}) {got:?} vs {want:?}");
        }
        assert_eq!(BackdropKind::parse("mesh"), BackdropKind::Gradient);
        assert_eq!(BackdropKind::parse("solid"), BackdropKind::Solid);
        assert_eq!(
            BackdropKind::parse("transparent"),
            BackdropKind::Transparent
        );
    }

    #[test]
    fn halftone_repeats_every_16_px_with_dark_and_light_dots() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(640, 360).unwrap();
        let mut p = plain();
        p.padding = 60.0;
        p.backdrop_kind = BackdropKind::Solid;
        p.halftone = true;
        let f = comp
            .render_frame_rgba(&[128, 128, 128, 255], 1, 1, &p)
            .unwrap();
        let base = rgb(&f, 640, 8, 8);
        assert!(close(base, p.color_a, 0.6));
        for (x, y) in [(4, 4), (12, 12), (20, 20), (36, 4)] {
            assert!(rgb(&f, 640, x, y)[1] < base[1], "dark dot at ({x},{y})");
        }
        for (x, y) in [(12, 4), (4, 12), (28, 20)] {
            assert!(rgb(&f, 640, x, y)[1] > base[1], "light dot at ({x},{y})");
        }
    }

    #[test]
    fn frame_shadow_scales_with_strength() {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(640, 360).unwrap();
        let mut p = plain();
        p.padding = 60.0;
        p.backdrop_kind = BackdropKind::Solid;
        let src = [128, 128, 128, 255];
        let none = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        p.shadow = 0.3;
        let soft = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        p.shadow = 1.0;
        let deep = comp.render_frame_rgba(&src, 1, 1, &p).unwrap();
        assert!(close(rgb(&none, 640, 320, 310), p.color_a, 0.6));
        let at = |f: &[u8], y| rgb(f, 640, 320, y)[1];
        assert!(at(&deep, 310) < at(&soft, 310) && at(&soft, 310) < at(&none, 310));
        assert!(at(&deep, 352) < at(&soft, 352));
        assert!(
            at(&deep, 30) > at(&deep, 330),
            "the shadow drops below the frame"
        );
    }

    fn cursor_pixels(comp: &mut GpuCompositor, p: &FrameRenderParams) -> (usize, usize, usize) {
        let src = [128, 128, 128, 255];
        let mut off = p.clone();
        off.draw_cursor = false;
        let base = comp.render_frame_rgba(&src, 1, 1, &off).unwrap();
        let on = comp.render_frame_rgba(&src, 1, 1, p).unwrap();
        let mut changed = 0;
        let mut dark = 0;
        let mut white = 0;
        for (a, b) in on.as_chunks::<4>().0.iter().zip(base.as_chunks::<4>().0) {
            if a == b {
                continue;
            }
            changed += 1;
            dark += usize::from(a[0] < 30);
            white += usize::from(a[0] > 230);
        }
        (changed, dark, white)
    }

    #[test]
    fn vector_arrow_cursor_scales_with_resolution_click_and_fades() {
        let _guard = gpu_lock();
        let mut p = plain();
        p.padding = 0.0;
        p.cursor_x = 0.5;
        p.cursor_y = 0.5;
        p.cursor_scale = 1.0;
        p.draw_cursor = true;
        let mut small = GpuCompositor::new(640, 360).unwrap();
        let (n_small, _, _) = cursor_pixels(&mut small, &p);
        let mut big = GpuCompositor::new(1280, 720).unwrap();
        let (n_big, dark, white) = cursor_pixels(&mut big, &p);
        assert!(dark > 40 && white > 20, "dark {dark} white {white}");
        let ratio = n_big as f32 / n_small as f32;
        assert!((3.0..5.0).contains(&ratio), "resolution ratio {ratio}");
        let mut pc = p.clone();
        pc.cursor_click_scale = 0.8;
        let (n_click, _, _) = cursor_pixels(&mut small, &pc);
        assert!(n_click < n_small, "{n_click} vs {n_small}");
        pc.cursor_click_scale = 1.0;
        pc.cursor_opacity = 0.0;
        assert_eq!(cursor_pixels(&mut small, &pc).0, 0);
        let src = [128, 128, 128, 255];
        let tip = small.render_frame_rgba(&src, 1, 1, &p).unwrap();
        let unit = 360.0 / 1080.0 * 1.45;
        let inside = rgb(
            &tip,
            640,
            320 + (4.0 * unit) as usize,
            180 + (12.0 * unit) as usize,
        );
        assert!(inside[0] < 40, "arrow body {inside:?}");
        assert_eq!(rgb(&tip, 640, 310, 170), [128, 128, 128]);
    }

    #[test]
    fn ripple_radius_follows_output_resolution() {
        let _guard = gpu_lock();
        let mut p = plain();
        p.padding = 0.0;
        p.cursor_x = 0.5;
        p.cursor_y = 0.5;
        p.cursor_scale = 1.0;
        p.ripple_progress = Some(1.0 - 0.5f32.cbrt());
        let src = [128, 128, 128, 255];
        let mut small = GpuCompositor::new(640, 360).unwrap();
        let s = small.render_frame_rgba(&src, 1, 1, &p).unwrap();
        let r_small = (8.0 + 0.5 * 26.0) * 360.0 / 1080.0;
        assert!(rgb(&s, 640, 320 + r_small as usize, 180)[0] > 150);
        let mut big = GpuCompositor::new(1280, 720).unwrap();
        let b = big.render_frame_rgba(&src, 1, 1, &p).unwrap();
        assert!(rgb(&b, 1280, 640 + (2.0 * r_small) as usize, 360)[0] > 150);
        assert_eq!(
            rgb(&b, 1280, 640 + (3.0 * r_small) as usize, 360),
            [128, 128, 128]
        );
    }

    #[test]
    fn motion_blur_follows_speed_and_zoom_velocity() {
        let _guard = gpu_lock();
        assert_eq!(
            per_output_frame(1.5, 2.0, 60),
            2.0 * per_output_frame(1.5, 1.0, 60)
        );
        assert_eq!(per_output_frame(1.5, 0.5, 60), 0.0125);
        let mut comp = GpuCompositor::new(640, 360).unwrap();
        let src: Vec<u8> = (0..64 * 64)
            .flat_map(|i| {
                if (i % 64) / 4 % 2 == 0 {
                    [250, 250, 250, 255]
                } else {
                    [5, 5, 5, 255]
                }
            })
            .collect();
        let mut p = plain();
        p.padding = 0.0;
        p.scale = 2.0;
        let still = comp.render_frame_rgba(&src, 64, 64, &p).unwrap();
        p.vel_x_uv = per_output_frame(0.6, 2.0, 60);
        let panned = comp.render_frame_rgba(&src, 64, 64, &p).unwrap();
        assert_ne!(still, panned);
        p.vel_x_uv = 0.0;
        p.vel_scale = per_output_frame(6.0, 1.0, 60);
        let zooming = comp.render_frame_rgba(&src, 64, 64, &p).unwrap();
        assert_ne!(still, zooming);
        assert_eq!(rgb(&zooming, 640, 320, 180), rgb(&still, 640, 320, 180));
    }

    #[test]
    fn browser_bar_renders_above_video_with_dark_and_light_chrome() -> Result<()> {
        let _guard = gpu_lock();
        let mut compositor = GpuCompositor::new(640, 360)?;
        let mut p = plain();
        p.browser_bar = true;
        p.content_size = Some([600.0, 300.0]);
        let source = [120, 120, 120, 255];
        let dark = compositor.render_frame_rgba(&source, 1, 1, &p)?;
        assert_eq!(rgb(&dark, 640, 31, 30), [255, 95, 87]);
        assert_eq!(rgb(&dark, 640, 38, 30), [254, 188, 46]);
        assert_eq!(rgb(&dark, 640, 45, 30), [40, 200, 64]);
        assert_eq!(rgb(&dark, 640, 120, 30), [28, 28, 31]);
        assert_eq!(rgb(&dark, 640, 120, 50), source[..3]);
        p.color_a = [0.95; 3];
        let light = compositor.render_frame_rgba(&source, 1, 1, &p)?;
        assert_eq!(rgb(&light, 640, 120, 30), [235, 235, 239]);
        Ok(())
    }

    #[test]
    fn ping_pong_readback_preserves_each_frame_and_drains_in_submission_order() -> Result<()> {
        let _guard = gpu_lock();
        let mut comp = GpuCompositor::new(70, 40)?;
        let mut p = plain();
        p.padding = 0.0;
        let from = [[150, 0, 0, 255], [0, 150, 0, 255], [0, 0, 150, 255]];
        let mut received = Vec::new();
        comp.submit_frame_rgba(&from[0], 1, 1, &p)?;
        comp.submit_frame_rgba(&from[1], 1, 1, &p)?;
        assert!(comp.read_frame_rgba(&mut received)?);
        comp.submit_frame_rgba(&from[2], 1, 1, &p)?;
        assert!(comp.read_frame_rgba(&mut received)?);
        assert!(comp.read_frame_rgba(&mut received)?);
        assert!(!comp.read_frame_rgba(&mut received)?);
        assert_eq!(received.len(), 3 * 70 * 40 * 4);
        for (frame, expected) in received.as_chunks::<{ 70 * 40 * 4 }>().0.iter().zip(from) {
            assert_eq!(rgb(frame, 70, 35, 20), expected[..3]);
        }
        Ok(())
    }

    #[test]
    fn wgsl_shader_passes_strict_naga_validation_and_abi_check() {
        let src = include_str!("compositor.wgsl");
        let parsed = naga::front::wgsl::parse_str(src);
        assert!(parsed.is_ok(), "WGSL parse failed: {:?}", parsed.err());
        let Ok(module) = parsed else { return };
        let mut validator = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        );
        let validated = validator.validate(&module);
        assert!(
            validated.is_ok(),
            "WGSL validation failed: {:?}",
            validated.err()
        );
        let Ok(info) = validated else { return };
        assert_eq!(module.entry_points.len(), 2);
        assert_eq!(module.entry_points[0].name, "vs_main");
        assert_eq!(module.entry_points[1].name, "fs_main");

        let fs_info = info.get_entry_point(1);
        let mut bound_slots: Vec<u32> = Vec::new();
        for (handle, var) in module.global_variables.iter() {
            if let Some(binding) = &var.binding {
                assert_eq!(binding.group, 0);
                assert!(
                    !fs_info[handle].is_empty(),
                    "shader binding {} is declared but unused in fs_main",
                    binding.binding
                );
                bound_slots.push(binding.binding);
            }
        }
        bound_slots.sort_unstable();
        assert_eq!(bound_slots, vec![0, 1, 2, 3, 4]);

        let uniforms_ty = module
            .types
            .iter()
            .find_map(|(_, ty)| (ty.name.as_deref() == Some("Uniforms")).then_some(&ty.inner));
        if let Some(naga::TypeInner::Struct { members, span }) = uniforms_ty {
            let bar = members
                .iter()
                .find(|member| member.name.as_deref() == Some("browser_bar_height"));
            assert_eq!(
                bar.map(|member| member.offset as usize),
                Some(std::mem::offset_of!(CompositorUniforms, browser_bar_height)),
            );
            let aligned_wgsl = (*span as usize).div_ceil(16) * 16;
            assert_eq!(
                aligned_wgsl,
                std::mem::size_of::<CompositorUniforms>(),
                "WGSL Uniforms byte size must match Rust CompositorUniforms"
            );
        } else {
            unreachable!("Uniforms struct must exist in compositor.wgsl");
        }
    }
}
