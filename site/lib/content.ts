import { SITE } from "./site";

export const FORMAT_ROWS = [
  { name: "Reels", canvas: "1080×1920", fps: "30", bitrate: "10 Mbps" },
  { name: "Shorts", canvas: "1080×1920", fps: "60", bitrate: "12 Mbps" },
  { name: "TikTok", canvas: "1080×1920", fps: "30", bitrate: "10 Mbps" },
  { name: "YouTube 4K", canvas: "3840×2160", fps: "60", bitrate: "53 Mbps" },
  { name: "X", canvas: "1920×1080", fps: "60", bitrate: "10 Mbps" },
  { name: "LinkedIn 4:5", canvas: "1080×1350", fps: "30", bitrate: "8 Mbps" },
  { name: "GitHub", canvas: "1280×720", fps: "30", bitrate: "Fits 10 MB" },
] as const;

/** Quick Annotate's tools, in the order its toolbar shows them. */
export const ANNOTATE_TOOLS = [
  { key: "V", label: "Select" },
  { key: "A", label: "Arrow" },
  { key: "R", label: "Box" },
  { key: "O", label: "Ellipse" },
  { key: "P", label: "Pen" },
  { key: "H", label: "Highlight" },
  { key: "B", label: "Redact" },
  { key: "T", label: "Text" },
  { key: "N", label: "Step" },
  { key: "C", label: "Crop" },
] as const;

export const SHORTCUT_GROUPS = [
  {
    title: "Anywhere",
    items: [
      { keys: ["Ctrl", "K"], label: "Command menu" },
      { keys: ["?"], label: "Every shortcut" },
      { keys: ["/"], label: "Search the library" },
    ],
  },
  {
    title: "Playback",
    items: [
      { keys: ["Space"], label: "Play or pause" },
      { keys: ["J", "K", "L"], label: "Shuttle back, pause, forward" },
      { keys: ["F"], label: "Full screen" },
    ],
  },
  {
    title: "Editing",
    items: [
      { keys: ["I"], label: "Trim in at the playhead" },
      { keys: ["O"], label: "Trim out at the playhead" },
      { keys: ["S"], label: "Cut a pause" },
      { keys: ["Z"], label: "Add a zoom" },
      { keys: ["Ctrl", "Z"], label: "Undo" },
    ],
  },
] as const;

export const MCP_TOOLS = [
  "reaper_list_projects",
  "reaper_get_project",
  "reaper_patch_project",
  "reaper_analyze_silences",
  "reaper_render_contact_sheet",
  "reaper_scan_secrets",
  "reaper_write_demo_script",
  "reaper_export_video",
] as const;

export const MCP_CONFIG = `{
  "mcpServers": {
    "reaper": { "command": "reaper-mcp" }
  }
}`;

export const SOURCE_AT_LAUNCH = "The source opens at launch.";

export const INSTALL = {
  aur: "paru -S reaper-studio",
  pkgbuild: `git clone ${SITE.repoUrl}
cd reaper/packaging
makepkg -si
reaper-studio studio`,
  source: `sudo pacman -S --needed rust bun ffmpeg gpu-screen-recorder \\
  gtk4 gtk4-layer-shell wl-clipboard tesseract grim slurp
git clone ${SITE.repoUrl} && cd reaper
bun install && bun run build
cargo build --release -p reaper-bridge -p reaper-overlay \\
  -p reaper-render -p reaper-mcp
./bin/reaper install
reaper studio`,
} as const;

export const FAQ = [
  {
    q: "Does Reaper need Hyprland?",
    a: "Reaper is built and tested on Hyprland. Window geometry, rounded window corners and the cursor, click and key log that drives auto zoom all come from Hyprland.",
  },
  {
    q: "Do I need an NVIDIA card?",
    a: "No. Exports try NVENC first, then VA-API and Quick Sync, then a software encoder: x264, x265 or SVT-AV1. NVIDIA cards export fastest.",
  },
  {
    q: "Does anything leave my computer?",
    a: "No. There's no account and no cloud service. The engine listens on 127.0.0.1 behind a token that only your user can read. Raw takes and projects stay in ~/.local/share/reaper, and exports go to ~/Videos/Reaper.",
  },
  {
    q: "Can I remove the Shot on REAPER mark?",
    a: "Yes. Click the Shot on REAPER row in the export menu. Reaper keeps that as your default, and each project remembers the choice it was exported with.",
  },
  {
    q: "Which files does it export?",
    a: "MP4 in H.264 for sharing, HEVC for a master copy and AV1 for showcase uploads, plus GIF. Screenshots save as images and can be copied, pinned or opened in the studio.",
  },
  {
    q: "Can I use my phone as the camera?",
    a: "Yes. An iPhone works over USB or Wi-Fi as a V4L2 camera. The setup guide is in docs/IPHONE-CAMERA.md.",
  },
  {
    q: "Is it free?",
    a: SITE.published
      ? "Yes. Reaper is open source under the MIT licence."
      : `Yes. Reaper is free and open source under the MIT licence. ${SOURCE_AT_LAUNCH}`,
  },
  {
    q: "How stable is it?",
    a: `It's alpha software, version ${SITE.version}. Expect rough edges, and ${
      SITE.published ? "report what breaks on GitHub" : "report what breaks once the source opens"
    }.`,
  },
] as const;
