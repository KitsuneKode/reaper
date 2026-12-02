struct Uniforms {
    out_size: vec2<f32>,
    frame_rect: vec4<f32>,      // x, y, w, h in output pixels
    cam_params: vec4<f32>,      // scale, center_x, center_y, radius_px
    vel_params: vec4<f32>,      // per output frame: center_x, center_y, scale; unused
    cursor_params: vec4<f32>,   // cursor_x_uv, cursor_y_uv, cursor_scale, draw_cursor (0 or 1)
    cursor_fx: vec4<f32>,       // click_scale, opacity, ripple progress (-1 if none), unused
    backdrop_params: vec4<f32>, // kind (0 gradient, 1 solid, 2 transparent), halftone, angle_rad, frame_index
    shadow_params: vec4<f32>,   // alpha, sigma_px, offset_y_px, unused
    color_a: vec4<f32>,
    color_b: vec4<f32>,
    color_c: vec4<f32>,
    webcam_rect: vec4<f32>,
    webcam_flags: vec4<f32>,
    webcam_crop: vec4<f32>,
    hud_rect: vec4<f32>,
    hud_alpha: f32,
    scene_alpha: f32,
    browser_bar_height: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var frame_tex: texture_2d<f32>;
@group(0) @binding(2) var frame_samp: sampler;
@group(0) @binding(3) var webcam_tex: texture_2d<f32>;
@group(0) @binding(4) var hud_tex: texture_2d<f32>;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

const FULLSCREEN_TRIANGLE = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 3.0,  1.0),
);

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    var out: VsOut;
    let p = FULLSCREEN_TRIANGLE[vid];
    out.pos = vec4<f32>(p, 0.0, 1.0);
    out.uv = vec2<f32>((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
    return out;
}

fn ign(pixel: vec2<f32>, frame_idx: f32) -> f32 {
    let p = pixel + vec2<f32>(frame_idx * 5.588238, frame_idx * 5.588238);
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

fn sd_rounded_box(p: vec2<f32>, half_size: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - half_size + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// Share of a Gaussian blur (sigma) of a hard edge that lands at signed distance d.
fn blurred_edge(d: f32, sigma: f32) -> f32 {
    return 1.0 / (1.0 + exp(1.702 * d / max(sigma, 1e-3)));
}

// Pixel coverage of a disc, as a 2D canvas antialiases arc fills.
fn disc(px: vec2<f32>, center: vec2<f32>, r: f32) -> f32 {
    return clamp(r - length(px - center) + 0.5, 0.0, 1.0);
}

// The preview's 16 px halftone tile: dark dots at (4,4) and (12,12), light at (12,4) and (4,12).
fn halftone(px: vec2<f32>, col: vec3<f32>) -> vec3<f32> {
    let cell = px - floor(px / 16.0) * 16.0;
    let dark = max(disc(cell, vec2<f32>(4.0, 4.0), 1.5), disc(cell, vec2<f32>(12.0, 12.0), 1.5));
    let light = max(disc(cell, vec2<f32>(12.0, 4.0), 1.0), disc(cell, vec2<f32>(4.0, 12.0), 1.0));
    var out = mix(col, vec3<f32>(10.0, 10.0, 14.0) / 255.0, dark * 0.14);
    out = mix(out, vec3<f32>(1.0), light * 0.09);
    return out;
}

fn sample_backdrop(px: vec2<f32>) -> vec3<f32> {
    let kind = u.backdrop_params.x;
    var col: vec3<f32>;
    if (kind > 1.5) {
        col = vec3<f32>(17.0, 17.0, 19.0) / 255.0;
    } else if (kind > 0.5) {
        col = u.color_a.rgb;
    } else {
        // Same line as gradientVector(): through the centre, long enough to touch both far corners.
        let dir = vec2<f32>(cos(u.backdrop_params.z), sin(u.backdrop_params.z));
        let half_len = 0.5 * (abs(dir.x) * u.out_size.x + abs(dir.y) * u.out_size.y);
        let t = clamp(dot(px - u.out_size * 0.5, dir) / max(2.0 * half_len, 1e-3) + 0.5, 0.0, 1.0);
        if (t < 0.52) {
            col = mix(u.color_a.rgb, u.color_b.rgb, t / 0.52);
        } else {
            col = mix(u.color_b.rgb, u.color_c.rgb, (t - 0.52) / 0.48);
        }
        // Triangular IGN dither to eliminate 8-bit gradient banding
        let n1 = ign(px, u.backdrop_params.w);
        let n2 = ign(px + vec2<f32>(17.0, 31.0), u.backdrop_params.w);
        col = col + vec3<f32>((n1 + n2 - 1.0) / 255.0);
    }
    if (u.backdrop_params.y > 0.5) {
        col = halftone(px, col);
    }
    return clamp(col, vec3<f32>(0.0), vec3<f32>(1.0));
}

struct Camera {
    scale: f32,
    focus: vec2<f32>,
};

// Camera at shutter offset f (-0.5..0.5 of a frame), with the same focus clamp as the preview.
fn camera_at(f: f32) -> Camera {
    var cam: Camera;
    cam.scale = max(1.0, u.cam_params.x + u.vel_params.z * f);
    let half_extent = vec2<f32>(0.5 / cam.scale);
    let center = u.cam_params.yz + u.vel_params.xy * f;
    cam.focus = clamp(center, half_extent, vec2<f32>(1.0) - half_extent);
    return cam;
}

fn source_uv(local_uv: vec2<f32>, cam: Camera) -> vec2<f32> {
    return clamp((local_uv - vec2<f32>(0.5)) / cam.scale + cam.focus, vec2<f32>(0.0), vec2<f32>(1.0));
}

fn sample_screen_zoomed(local_uv: vec2<f32>) -> vec3<f32> {
    // 180 degree shutter: the exposure spans half of the frame-to-frame camera motion.
    let shutter = 0.5;
    let base_uv = source_uv(local_uv, camera_at(0.0));
    let uv_open = source_uv(local_uv, camera_at(-0.5 * shutter));
    let uv_close = source_uv(local_uv, camera_at(0.5 * shutter));
    let streak_px = length((uv_close - uv_open) * max(1.0, u.cam_params.x) * u.frame_rect.zw);
    if (streak_px < 0.75) {
        return textureSampleLevel(frame_tex, frame_samp, base_uv, 0.0).rgb;
    }
    var acc = vec3<f32>(0.0);
    let samples = 16;
    for (var i = 0; i < samples; i = i + 1) {
        let f = ((f32(i) / f32(samples - 1)) - 0.5) * shutter;
        acc = acc + textureSampleLevel(frame_tex, frame_samp, source_uv(local_uv, camera_at(f)), 0.0).rgb;
    }
    return acc / f32(samples);
}

const ARROW_POLY = array<vec2<f32>, 7>(
    vec2<f32>(0.0, 0.0),
    vec2<f32>(0.0, 20.0),
    vec2<f32>(5.2, 15.2),
    vec2<f32>(8.8, 23.0),
    vec2<f32>(12.2, 21.5),
    vec2<f32>(8.6, 13.8),
    vec2<f32>(15.2, 13.8),
);

// Signed distance to the preview's arrow cursor (drawCursor in composite.ts), tip at the origin.
fn sd_arrow(p: vec2<f32>) -> f32 {
    var d = dot(p - ARROW_POLY[0], p - ARROW_POLY[0]);
    var s = 1.0;
    var j = 6;
    for (var i = 0; i < 7; i = i + 1) {
        let vi = ARROW_POLY[i];
        let vj = ARROW_POLY[j];
        let e = vj - vi;
        let w = p - vi;
        let b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
        d = min(d, dot(b, b));
        let c = vec3<bool>((p.y >= vi.y), (p.y < vj.y), (e.x * w.y > e.y * w.x));
        if (all(c) || all(!c)) {
            s = -s;
        }
        j = i;
    }
    return s * sqrt(d);
}

fn draw_cursor(px: vec2<f32>, tip: vec2<f32>, size: f32, opacity: f32, base: vec3<f32>) -> vec3<f32> {
    var col = base;
    let shadow_d = sd_arrow((px - tip - vec2<f32>(0.0, 1.5 * size)) / size) * size;
    col = mix(col, vec3<f32>(0.0), blurred_edge(shadow_d, 3.0 * size) * 0.35 * opacity);
    let d = sd_arrow((px - tip) / size) * size;
    let fill = clamp(0.5 - d, 0.0, 1.0);
    col = mix(col, vec3<f32>(10.0) / 255.0, fill * opacity);
    let stroke = clamp(0.5 - (abs(d) - 0.8 * size), 0.0, 1.0);
    col = mix(col, vec3<f32>(1.0), stroke * opacity);
    return col;
}

fn browser_chrome(px: vec2<f32>) -> vec3<f32> {
    let h = u.browser_bar_height;
    let rel = px - vec2<f32>(u.frame_rect.x, u.frame_rect.y - h);
    let light = dot(u.color_a.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)) > 0.65;
    let base = select(vec3<f32>(28.0, 28.0, 31.0), vec3<f32>(235.0, 235.0, 239.0), light) / 255.0;
    let tint = vec3<f32>(select(1.0, 0.0, light));
    var color = mix(base, tint, 0.08 * clamp(rel.y - h + 1.0, 0.0, 1.0));
    let pill_h = h * 0.56;
    let pill_w = min(u.frame_rect.z * 0.42, pill_h * 18.0);
    let pill_dist = sd_rounded_box(
        rel - vec2<f32>(u.frame_rect.z * 0.5, h * 0.5),
        vec2<f32>(pill_w, pill_h) * 0.5,
        pill_h * 0.5,
    );
    color = mix(color, tint, clamp(0.5 - pill_dist, 0.0, 1.0) * 0.07);
    let r = h * 0.13;
    let start = max(h * 0.62, u.cam_params.w * 0.7);
    const LIGHTS = array<vec3<f32>, 3>(
        vec3<f32>(255.0, 95.0, 87.0),
        vec3<f32>(254.0, 188.0, 46.0),
        vec3<f32>(40.0, 200.0, 64.0),
    );
    for (var i = 0u; i < 3u; i += 1u) {
        let c = vec2<f32>(start + f32(i) * r * 3.4, h * 0.5);
        color = mix(color, LIGHTS[i] / 255.0, disc(rel, c, r));
    }
    return color;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let px = in.uv * u.out_size;
    var color = sample_backdrop(px);

    let bar_half = vec2<f32>(0.0, u.browser_bar_height * 0.5);
    let f_center = u.frame_rect.xy + u.frame_rect.zw * 0.5 - bar_half;
    let f_half = u.frame_rect.zw * 0.5 + bar_half;
    let radius = u.cam_params.w;

    // Analytic Gaussian drop shadow, as the preview's canvas shadow on the frame.
    if (u.shadow_params.x > 0.0) {
        let d_shadow = sd_rounded_box(px - (f_center + vec2<f32>(0.0, u.shadow_params.z)), f_half, radius);
        let shadow_a = blurred_edge(d_shadow, u.shadow_params.y) * u.shadow_params.x;
        color = mix(color, vec3<f32>(0.0), shadow_a * u.scene_alpha);
    }

    // Screen frame with crisp AA rounded corners over the preview's black underlay
    let d_frame = sd_rounded_box(px - f_center, f_half, radius);
    let frame_alpha = 1.0 - smoothstep(-0.75, 0.75, d_frame);
    if (frame_alpha > 0.001 && px.y < u.frame_rect.y && u.browser_bar_height > 0.0) {
        color = mix(color, browser_chrome(px), frame_alpha * u.scene_alpha);
    } else if (frame_alpha > 0.001) {
        color = mix(color, vec3<f32>(0.0), frame_alpha * u.scene_alpha);
        let local_uv = (px - u.frame_rect.xy) / u.frame_rect.zw;
        var screen_col = sample_screen_zoomed(local_uv);

        // Cursor position and size in zoomed frame space; the preview draws both under the camera transform.
        let cam = camera_at(0.0);
        let cur_local = (u.cursor_params.xy - cam.focus) * cam.scale + vec2<f32>(0.5, 0.5);
        let cur_px = u.frame_rect.xy + cur_local * u.frame_rect.zw;
        let unit = u.frame_rect.w / 1080.0 * cam.scale;

        // Expanding click ripple
        let rp = u.cursor_fx.z;
        if (rp >= 0.0 && rp <= 1.0) {
            let eased = 1.0 - pow(1.0 - rp, 3.0);
            let ring_r = (8.0 + eased * 26.0) * unit * u.cursor_params.z;
            let dist = length(px - cur_px);
            let fill_mask = clamp(ring_r - dist + 0.5, 0.0, 1.0);
            let ring_mask = clamp(unit - abs(dist - ring_r) + 0.5, 0.0, 1.0);
            let fade = 1.0 - rp;
            screen_col = mix(screen_col, vec3<f32>(1.0), fill_mask * fade * 0.14);
            screen_col = mix(screen_col, vec3<f32>(1.0), ring_mask * fade * 0.85);
        }

        // Vector arrow cursor (suppressed when cursor_baked_in = true)
        let opacity = u.cursor_fx.y;
        if (u.cursor_params.w > 0.5 && opacity > 0.01) {
            let size = unit * 1.45 * u.cursor_params.z * u.cursor_fx.x;
            if (size > 0.01) {
                screen_col = draw_cursor(px, cur_px, size, opacity, screen_col);
            }
        }

        color = mix(color, screen_col, frame_alpha * u.scene_alpha);
    }

    if (u.webcam_flags.x > 0.5) {
        let half_size = vec2<f32>(u.webcam_rect.z * 0.5);
        let rel = px - (u.webcam_rect.xy + half_size);
        let radius_wc = u.webcam_rect.w;
        let shadow_dist = sd_rounded_box(rel - vec2<f32>(0.0, 8.0), half_size, radius_wc);
        color *= 1.0 - u.scene_alpha * u.webcam_crop.z * (1.0 - smoothstep(-24.0, 24.0, shadow_dist));
        let dist = sd_rounded_box(rel, half_size, radius_wc);
        let coverage = clamp(0.5 - dist, 0.0, 1.0);
        if (coverage > 0.0) {
            let zoom = max(u.webcam_flags.w, 1e-4);
            let wc_size = max(u.webcam_rect.z, 1e-4);
            var local = (rel / wc_size - u.webcam_crop.xy * (zoom - 1.0)) / zoom;
            if (u.webcam_flags.y > 0.5) { local.x = -local.x; }
            let dims = max(vec2<f32>(textureDimensions(webcam_tex)), vec2<f32>(1.0));
            let side = min(dims.x, dims.y);
            let extent = vec2<f32>((side - 1.0) * 0.5);
            let uv = vec2<f32>(0.5) + clamp(local * side, -extent, extent) / dims;
            let camera = textureSampleLevel(webcam_tex, frame_samp, uv, 0.0);
            let face_alpha = coverage * u.scene_alpha;
            color = mix(color, vec3<f32>(21.0, 21.0, 23.0) / 255.0, face_alpha);
            color = mix(color, camera.rgb, camera.a * face_alpha);
            let rim = coverage - clamp(0.5 - (dist + 1.5), 0.0, 1.0);
            color = mix(color, vec3<f32>(1.0), rim * 0.22 * u.webcam_flags.z * u.scene_alpha);
        }
    }
    if (u.hud_alpha > 0.0) {
        let uv = (px - u.hud_rect.xy) / max(u.hud_rect.zw, vec2<f32>(1e-4));
        if (all(uv >= vec2<f32>(0.0)) && all(uv < vec2<f32>(1.0))) {
            // The pill texture stores premultiplied RGBA so filtered edges stay clean.
            let pill = textureSampleLevel(hud_tex, frame_samp, uv, 0.0);
            color = color * (1.0 - pill.a * u.hud_alpha) + pill.rgb * u.hud_alpha;
        }
    }
    return vec4<f32>(color, 1.0);
}
