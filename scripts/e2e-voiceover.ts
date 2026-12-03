#!/usr/bin/env bun
/**
 * Voice-over end to end, headless: a private reaper-bridge (its own HOME, runtime and data
 * folders) serves the built studio; Chrome records takes from its fake microphone, saves
 * them through the bridge, survives a reload, and retries after a failed upload. The
 * bridge then renders the mix and the narration is measured on the output clock.
 *
 *   bun run build && cargo build -p reaper-bridge && bun run scripts/e2e-voiceover.ts
 *
 * REAPER_E2E_DIR picks the work folder (default: a fresh one under ~/.cache/reaper-e2e),
 * REAPER_E2E_PORT the bridge port, REAPER_E2E_CHROME the browser.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { createDemoVideoProject } from "../src/lib/presets";
import type { VideoProject, VoiceOverClip } from "../src/lib/types";

const ROOT = path.resolve(import.meta.dir, "..");
const PROJECT_ID = "narration-e2e";
const SPEED = 2;
const VIDEO_S = 12;

const bridgeBin = process.env.REAPER_BRIDGE_BIN ?? path.join(ROOT, "target/debug/reaper-bridge");
const chrome = process.env.REAPER_E2E_CHROME ?? "/usr/bin/google-chrome-stable";
const port = Number(process.env.REAPER_E2E_PORT ?? 1498);
const work =
  process.env.REAPER_E2E_DIR ??
  fs.mkdtempSync(path.join(os.homedir(), ".cache", "reaper-e2e-voiceover-"));
const ownWork = !process.env.REAPER_E2E_DIR;

for (const need of [bridgeBin, chrome, path.join(ROOT, "dist/index.html")]) {
  if (!fs.existsSync(need)) throw new Error(`missing ${need} (build first)`);
}

const dirs = {
  home: path.join(work, "home"),
  run: path.join(work, "run"),
  data: path.join(work, "data"),
};
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
const media = path.join(dirs.data, "media");
const projects = path.join(dirs.data, "projects");
fs.mkdirSync(media, { recursive: true, mode: 0o700 });
fs.mkdirSync(projects, { recursive: true, mode: 0o700 });

function ffmpeg(args: string[]) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...args]);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.toString()}`);
}

const clip = path.join(media, "clip.mp4");
ffmpeg([
  "-f",
  "lavfi",
  "-i",
  `testsrc2=size=640x360:rate=30:duration=${VIDEO_S}`,
  "-f",
  "lavfi",
  "-i",
  `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${VIDEO_S}`,
  "-map",
  "0:v",
  "-map",
  "1:a",
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
  "-shortest",
  clip,
]);

const voice = path.join(work, "voice.wav");
ffmpeg([
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:sample_rate=48000:duration=30",
  "-ac",
  "1",
  voice,
]);

const base = createDemoVideoProject();
const project = {
  ...base,
  id: PROJECT_ID,
  title: "Narration e2e",
  video_path: clip,
  telemetry_path: null,
  width: 640,
  height: 360,
  fps: 30,
  duration_ms: VIDEO_S * 1000,
  trim: { start_ms: 0, end_ms: VIDEO_S * 1000, cuts: [], speed: SPEED },
  zooms: [],
  chapters: [],
  audio_tracks: ["system"],
  webcam: { ...base.webcam, enabled: false },
} as Partial<VideoProject>;
delete project.telemetry;
delete project.demo_mode;
fs.writeFileSync(
  path.join(projects, `${PROJECT_ID}.reaper.json`),
  JSON.stringify(project, null, 2),
  { mode: 0o600 },
);

const baseUrl = `http://127.0.0.1:${port}`;
const bridge = spawn(bridgeBin, [], {
  env: {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: dirs.home,
    XDG_RUNTIME_DIR: dirs.run,
    XDG_DATA_HOME: path.join(dirs.home, ".local/share"),
    XDG_STATE_HOME: path.join(dirs.home, ".local/state"),
    REAPER_DATA_DIR: dirs.data,
    REAPER_BRIDGE_PORT: String(port),
    REAPER_DIST_DIR: path.join(ROOT, "dist"),
    REAPER_IDLE_EXIT_SECS: "300",
  },
  stdio: ["ignore", "ignore", "pipe"],
});
let bridgeLog = "";
bridge.stderr?.on("data", (d: Buffer) => {
  bridgeLog += d.toString();
});

async function waitForBridge(): Promise<string> {
  const tokenFile = path.join(dirs.run, "reaper", "bridge.token");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const tok = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, "utf8").trim() : "";
    if (tok) {
      const ok = await fetch(`${baseUrl}/api/health`).then(
        (r) => r.ok,
        () => false,
      );
      if (ok) return tok;
    }
    await Bun.sleep(80);
  }
  throw new Error(`bridge did not start:\n${bridgeLog}`);
}

const log = (...a: unknown[]) => console.warn("·", ...a);

async function api<T>(token: string, p: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${baseUrl}${p}`, {
    ...init,
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json", ...init.headers },
  });
  if (!res.ok) throw new Error(`${p}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function takesOnDisk(token: string): Promise<VoiceOverClip[]> {
  const p = await api<VideoProject>(token, `/api/projects/${PROJECT_ID}`);
  return p.audio_mix?.voiceovers ?? [];
}

async function untilTakes(token: string, count: number): Promise<VoiceOverClip[]> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const takes = await takesOnDisk(token);
    if (takes.length >= count) return takes;
    if (Date.now() > deadline) throw new Error(`expected ${count} takes, have ${takes.length}`);
    await Bun.sleep(150);
  }
}

async function recordTake(page: Page, seconds: number) {
  await page.getByRole("button", { name: "Record a voice-over from the playhead" }).click();
  const stop = page.getByRole("button", { name: "Stop the voice-over" });
  await stop.waitFor({ timeout: 10_000 });
  const started = Date.now();
  await page.waitForTimeout(seconds * 1000);
  await stop.click();
  const wallMs = Date.now() - started;
  await page
    .getByRole("button", { name: "Record a voice-over from the playhead" })
    .and(page.locator(":enabled"))
    .waitFor({ timeout: 20_000 });
  return wallMs;
}

async function rewind(page: Page) {
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft");
}

async function settledPending(page: Page): Promise<number> {
  const deadline = Date.now() + 5000;
  let n = await pendingInBrowser(page);
  while (n !== 0 && Date.now() < deadline) {
    await Bun.sleep(100);
    n = await pendingInBrowser(page);
  }
  return n;
}

async function pendingInBrowser(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open("reaper-pending-takes", 1);
        req.addEventListener("success", () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("takes")) return resolve(0);
          const count = db.transaction("takes").objectStore("takes").count();
          count.addEventListener("success", () => resolve(count.result));
        });
        req.addEventListener("error", () => resolve(-1));
      }),
  );
}

function audibleSpanMs(file: string): { start: number; end: number; total: number } {
  const r = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-ac", "1", "-ar", "48000", "-f", "f32le", "pipe:1"],
    {
      maxBuffer: 1 << 28,
    },
  );
  if (r.status !== 0) throw new Error(`decode failed: ${r.stderr.toString()}`);
  const buf = r.stdout as Buffer;
  const pcm = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  const rms: number[] = [];
  for (let i = 0; i + 48 <= pcm.length; i += 48) {
    let s = 0;
    for (let j = i; j < i + 48; j++) s += (pcm[j] ?? 0) ** 2;
    rms.push(Math.sqrt(s / 48));
  }
  const peak = Math.max(...rms);
  const first = rms.findIndex((v) => v > peak * 0.05);
  const last = rms.findLastIndex((v) => v > peak * 0.05);
  return { start: first, end: last + 1, total: pcm.length / 48 };
}

let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
try {
  const token = await waitForBridge();
  log(`bridge up on ${baseUrl}, data in ${dirs.data}`);

  // The upload route refuses what it must, before reading a body.
  const tiny = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);
  const missing = await fetch(`${baseUrl}/api/media/voiceover?project=nope`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "audio/webm" },
    body: tiny,
  });
  assert.equal(missing.status, 404, "a take for a missing project is refused");
  const asJson = await fetch(`${baseUrl}/api/media/voiceover?project=${PROJECT_ID}`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(asJson.status, 415, "a JSON body is refused");
  const sneaky = await fetch(`${baseUrl}/api/media/voiceover?project=..%2Fescape`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "audio/webm" },
    body: tiny,
  });
  assert.equal(sneaky.status, 400, "a path in the project id is refused");
  const huge = await fetch(`${baseUrl}/api/media/voiceover?project=${PROJECT_ID}`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "audio/webm" },
    body: new Uint8Array(33 * 1024 * 1024),
  });
  assert.equal(huge.status, 413, "an oversized take is refused");
  log("upload route: 404 missing project, 415 JSON, 400 bad id, 413 oversized");

  browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${voice}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(["microphone"], { origin: baseUrl });
  const page = await context.newPage();
  page.on("pageerror", (e) => log("page error:", e.message));

  const { code } = await api<{ code: string }>(token, "/api/auth/code", {
    method: "POST",
    body: "{}",
  });
  await page.goto(`${baseUrl}/?code=${code}&project=${PROJECT_ID}`);
  await page.getByRole("button", { name: "Record a voice-over from the playhead" }).waitFor();

  // 1. Record at 2x, save, reload: the take is there with its real length.
  const wallMs = await recordTake(page, 2.5);
  let takes = await takesOnDisk(token);
  assert.equal(takes.length, 1, "one take saved");
  const first = takes[0]!;
  log(
    `take 1: recorded ${wallMs} ms wall, saved duration_ms ${first.duration_ms}, anchor ${first.anchor}`,
  );
  assert.equal(first.anchor, "output");
  assert.ok(first.path.startsWith(media), `take lives in the media folder: ${first.path}`);
  assert.ok(Math.abs(first.duration_ms - wallMs) < 400, "duration is real time, not × speed");
  assert.equal(await settledPending(page), 0, "nothing left pending after a clean save");

  await page.reload();
  const pill = page.locator(".ve-vo-pill").first();
  await pill.waitFor();
  const pillText = (await pill.textContent()) ?? "";
  log(`after reload the track shows "${pillText.trim()}"`);
  assert.ok(pillText.includes(`${(Math.round(first.duration_ms / 100) / 10).toFixed(1)}s`));

  // 2. A failed upload keeps the take and Retry saves it.
  await rewind(page);
  let failures = 1;
  await page.route("**/api/media/voiceover**", async (route) => {
    if (failures > 0) {
      failures -= 1;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: '{"error":"disk full"}',
      });
    } else {
      await route.continue();
    }
  });
  await recordTake(page, 1.5);
  const retry = page.getByRole("button", { name: "Retry" });
  await retry.waitFor({ timeout: 10_000 });
  assert.equal((await takesOnDisk(token)).length, 1, "a failed upload adds nothing");
  assert.equal(await pendingInBrowser(page), 1, "the failed take is kept on the device");
  log("upload failed (500) → toast with Retry / Discard, take kept in IndexedDB");
  await retry.click();
  await untilTakes(token, 2);
  takes = await takesOnDisk(token);
  const group = takes.filter((t) => t.group === takes[1]?.group);
  log(
    `retry saved it: ${takes.length} takes, ${group.length} in one group, active: ${takes
      .filter((t) => t.active !== false)
      .map((t) => `take ${t.take}`)
      .join(", ")}`,
  );
  assert.equal(await settledPending(page), 0, "retry clears the local copy");
  assert.equal(
    takes.filter((t) => t.active !== false).length,
    1,
    "the retake is the one active take",
  );

  // 3. A take that never reached the project is offered again after a reload.
  failures = 1;
  await recordTake(page, 1.2);
  await page.getByRole("button", { name: "Retry" }).waitFor();
  await page.unroute("**/api/media/voiceover**");
  await page.reload();
  const again = page.getByRole("button", { name: "Retry" });
  await again.waitFor({ timeout: 10_000 });
  log("after a reload the unsaved take is offered again");
  await again.click();
  await untilTakes(token, 3);
  assert.equal(await settledPending(page), 0, "the late retry clears the local copy");

  // 4. Switch back to take 1 alone, render the mix, measure it on the output clock.
  const onlyFirst = (await takesOnDisk(token)).map((t) => ({ ...t, active: t.id === first.id }));
  const current = await api<VideoProject>(token, `/api/projects/${PROJECT_ID}`);
  const mix = await api<{ preview_audio_path: string }>(
    token,
    `/api/projects/${PROJECT_ID}/audio-mix`,
    {
      method: "POST",
      body: JSON.stringify({ ...current.audio_mix, voiceovers: onlyFirst, normalize_lufs: false }),
    },
  );
  const span = audibleSpanMs(mix.preview_audio_path);
  const expectStart = first.start_ms / SPEED;
  log(
    `mix at ${SPEED}x: ${span.total.toFixed(0)} ms long; take 1 audible ${span.start}–${span.end} ms ` +
      `(${span.end - span.start} ms; take is ${first.duration_ms} ms, mapped start ${expectStart} ms)`,
  );
  assert.ok(Math.abs(span.total - (VIDEO_S * 1000) / SPEED) < 60, "mix follows the edit");
  assert.ok(Math.abs(span.start - expectStart) < 120, "take starts at its mapped output time");
  assert.ok(
    Math.abs(span.end - span.start - first.duration_ms) < 200,
    "take keeps its real length at 2x",
  );
  const shots = process.env.REAPER_E2E_SHOTS;
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    await page.waitForTimeout(600);
    await page.locator(".ve-timeline").screenshot({ path: path.join(shots, "timeline.png") });
    await page
      .getByRole("button", { name: /takes, volume, remove/ })
      .first()
      .click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(shots, "take-menu.png") });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Mute the voice-over track" }).click();
    await page.waitForTimeout(300);
    await page.locator(".ve-timeline").screenshot({ path: path.join(shots, "muted.png") });
    log(`screenshots in ${shots}`);
  }

  console.warn("✓ voice-over e2e passed");
} finally {
  await browser?.close().catch(() => undefined);
  bridge.kill("SIGTERM");
  await new Promise((r) => bridge.once("exit", r));
  if (ownWork) fs.rmSync(work, { recursive: true, force: true });
}
