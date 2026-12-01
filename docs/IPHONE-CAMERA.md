# Using Your iPhone as a Webcam in Reaper (Linux / Hyprland / Omarchy)

Reaper's Webcam Face Bubble works with **any V4L2 camera**, including your iPhone over **USB Lightning/USB-C** (zero Wi-Fi jitter) or **local Wi-Fi**!

## Check System Readiness

```sh
reaper iphone-cam --status
```

This reports whether `v4l2loopback`, `ffmpeg`, and `iproxy` (`usbmuxd`) are ready and lists all `/dev/video*` devices.

## Method 1: Wired USB iPhone Camera (Lowest Latency — Recommended)

1. Install virtual camera & USB muxer once on Arch / Omarchy:
   ```sh
   sudo pacman -S --needed v4l2loopback-dkms libusbmuxd usbmuxd
   sudo systemctl enable --now usbmuxd
   sudo modprobe v4l2loopback video_nr=10 card_label="Reaper iPhone Cam" exclusive_caps=1
   ```
2. On your iPhone, start any RTSP/MJPEG camera app (e.g., **Camo**, **DroidCam**, **Moblin**, or **IP Camera Lite**) streaming on port `8554` (or `4747`).
3. Plug in USB and forward the port:
   ```sh
   reaper iphone-cam --usb 8554
   ```
4. Pipe the stream into `/dev/video10`:
   ```sh
   reaper iphone-cam --url rtsp://127.0.0.1:8554/live /dev/video10
   ```
5. In **Reaper Studio** → **Webcam & iPhone**, select **`Reaper iPhone Cam`** from the camera dropdown and click **Cam**!

## Method 2: Wi-Fi Local Stream (No USB Cable)

```sh
sudo modprobe v4l2loopback video_nr=10 card_label="Reaper iPhone Cam" exclusive_caps=1
reaper iphone-cam --url rtsp://<iphone-local-ip>:8554/live /dev/video10
```

## Method 3: Zero Kernel Modules (VDO.Ninja / Browser Camera)

If you don't want to load `v4l2loopback`, you can pair iPhone apps like **Iriun Webcam** or **OBS Virtual Camera** (which register directly as a PipeWire/V4L2 camera visible to Chrome/WebKitGTK), then choose it directly inside Reaper Studio's camera picker.

## Troubleshooting iPhone Camera

- **Camera doesn't appear in browser dropdown**: Always pass `exclusive_caps=1` to `v4l2loopback` — Chromium/WebKitGTK ignores V4L2 devices without `exclusive_caps=1`.
- **Aspect ratio / portrait phone**: `reaper-iphone-cam` automatically letterboxes/scales to `1280x720 yuv420p`, and Reaper's Webcam Face Bubble center-crops into a clean Circle, Squircle, or Rounded frame with optional mirroring and Auto-Shrink on Zoom.
