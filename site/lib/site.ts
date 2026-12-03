const REPO = "https://github.com/kitsunekode/reaper";

export const SITE = {
  name: "Reaper",
  title: "Reaper: screen recorder and launch-video studio for Linux",
  description:
    "Record your screen, camera and voice on Hyprland. Reaper zooms where you click, smooths the cursor and exports Reels, Shorts and YouTube cuts on your GPU. Local, open source, no account.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://reaper.kitsunekode.in",
  version: "0.0.4 alpha",
  licence: "MIT",
  repo: REPO,
  docs: {
    agents: `${REPO}/blob/main/docs/AGENT-API.md`,
    formats: `${REPO}/blob/main/docs/FORMATS.md`,
    troubleshooting: `${REPO}/blob/main/docs/TROUBLESHOOTING.md`,
    iphone: `${REPO}/blob/main/docs/IPHONE-CAMERA.md`,
    licence: `${REPO}/blob/main/LICENSE`,
    issues: `${REPO}/issues`,
  },
} as const;
