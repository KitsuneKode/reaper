import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The one place the repository address lives, and the one switch that decides
 * whether the site links to it. The repository is not public yet, so every
 * link to it would be a 404. Flip `PUBLISHED` to `true` on the day the repo
 * opens; nothing else needs to change.
 */
const REPO_URL = "https://github.com/KitsuneKode/reaper";
export const PUBLISHED = true;

/** A link into the repository, or null while the repository is private. */
const repoLink = (path = ""): string | null => (PUBLISHED ? `${REPO_URL}${path}` : null);

/** The release version, read from the repo's package.json when the site builds. */
function releaseVersion(): string {
  const file = join(process.cwd(), "..", "package.json");
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  const version =
    typeof parsed === "object" && parsed !== null && "version" in parsed
      ? parsed.version
      : undefined;
  if (typeof version !== "string" || version === "") {
    throw new Error(`${file} has no version string`);
  }
  return version;
}

export const SITE = {
  name: "Reaper",
  title: "Reaper: screen recorder and launch-video studio for Linux",
  description:
    "Record your screen, camera and voice on Hyprland. Reaper zooms where you click, smooths the cursor and exports Reels, Shorts and YouTube cuts on your GPU. Local, open source, no account.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://reaper-studio.vercel.app",
  version: releaseVersion(),
  licence: "MIT",
  licenceId: "https://spdx.org/licenses/MIT.html",
  published: PUBLISHED,
  repoUrl: REPO_URL,
  repo: repoLink(),
  docs: {
    agents: repoLink("/blob/main/docs/AGENT-API.md"),
    formats: repoLink("/blob/main/docs/FORMATS.md"),
    troubleshooting: repoLink("/blob/main/docs/TROUBLESHOOTING.md"),
    iphone: repoLink("/blob/main/docs/IPHONE-CAMERA.md"),
    licence: repoLink("/blob/main/LICENSE"),
    issues: repoLink("/issues"),
  },
} as const;
