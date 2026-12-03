#!/usr/bin/env bun
/**
 * Ephemeral Real-Bridge API Contract Suite
 * Spawns the actual compiled `reaper-bridge` binary in a private TMPDIR on an
 * ephemeral loopback port and proves auth, HEAD, CAS 409, /api/reveal confinement,
 * and non-overwriting PNG export against the real executable.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function findBridgeBin(): string {
  const override = process.env.REAPER_BRIDGE_BIN?.trim();
  if (override) {
    if (!fs.existsSync(override)) {
      throw new Error(`REAPER_BRIDGE_BIN does not exist: ${override}`);
    }
    return override;
  }
  for (const rel of ["target/release/reaper-bridge", "target/debug/reaper-bridge"]) {
    const p = path.join(ROOT, rel);
    if (fs.existsSync(p)) return p;
  }
  throw new Error("reaper-bridge binary not built; run cargo build first");
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("failed to allocate free port")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForBridge(baseUrl: string, tokenFile: string, timeoutMs = 6000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(tokenFile)) {
      const tok = fs.readFileSync(tokenFile, "utf8").trim();
      if (tok) {
        try {
          const res = await fetch(`${baseUrl}/api/health`);
          if (res.ok) return tok;
        } catch {
          // retry until listening
        }
      }
    }
    await Bun.sleep(60);
  }
  throw new Error("ephemeral reaper-bridge did not become healthy in time");
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "reaper-bridge-contract-"));
const runDir = path.join(work, "run");
const dataDir = path.join(work, "data");
const stateDir = path.join(work, "state");
const homeDir = path.join(work, "home");
fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
fs.mkdirSync(path.join(homeDir, "Pictures", "Screenshots"), { recursive: true });
fs.mkdirSync(path.join(homeDir, "Videos", "Reaper"), { recursive: true });

const port = await getFreePort();
const baseUrl = `http://127.0.0.1:${port}`;
const tokenFile = path.join(runDir, "reaper", "bridge.token");

const child = spawn(findBridgeBin(), [], {
  env: {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: homeDir,
    TMPDIR: work,
    XDG_RUNTIME_DIR: runDir,
    XDG_DATA_HOME: dataDir,
    XDG_STATE_HOME: stateDir,
    REAPER_BRIDGE_PORT: String(port),
    REAPER_DIST_DIR: path.join(ROOT, "dist"),
    REAPER_IDLE_EXIT_SECS: "60",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

try {
  const token = await waitForBridge(baseUrl, tokenFile);

  // 1. Unauthenticated /api/health returns 200
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200, "GET /api/health must return 200");

  // 2. Studio HTML and favicons are served with the expected MIME types and bytes
  const staticAssets = {
    "index.html": "text/html; charset=utf-8",
    "favicon.svg": "image/svg+xml",
    "favicon.ico": "image/vnd.microsoft.icon",
  };
  for (const [name, mime] of Object.entries(staticAssets)) {
    const asset = name === "index.html" ? "/" : `/${name}`;
    const expected = fs.readFileSync(path.join(ROOT, "dist", name));
    const head = await fetch(`${baseUrl}${asset}`, { method: "HEAD" });
    assert.equal(head.status, 200, `HEAD ${asset} must return 200`);
    assert.equal(Number(head.headers.get("content-length")), expected.length);
    assert.equal(head.headers.get("content-type"), mime);
    assert.equal(head.headers.get("x-content-type-options"), "nosniff");
    const get = await fetch(`${baseUrl}${asset}`);
    assert.equal(get.status, 200, `GET ${asset} must return 200`);
    assert.equal(get.headers.get("content-type"), mime);
    assert.deepEqual(Buffer.from(await get.arrayBuffer()), expected);
  }

  // 3. Unauthenticated API access is rejected with 401
  const unauth = await fetch(`${baseUrl}/api/projects`);
  assert.equal(unauth.status, 401, "unauthenticated /api/projects must return 401");

  // 4. Evil Origin is rejected: no CORS header on GET, 403 on state-changing POST
  const badOriginGet = await fetch(`${baseUrl}/api/status`, {
    headers: { "X-Reaper-Token": token, Origin: "https://evil.example" },
  });
  assert.equal(
    badOriginGet.headers.get("access-control-allow-origin"),
    null,
    "cross-origin GET must never grant CORS header",
  );
  const badOriginPost = await fetch(`${baseUrl}/api/reveal`, {
    method: "POST",
    headers: {
      "X-Reaper-Token": token,
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ folder: "exports" }),
  });
  assert.equal(badOriginPost.status, 403, "cross-origin POST must be blocked with 403");

  // 5. One-time auth code works once and rejects replay
  const codeRes = await fetch(`${baseUrl}/api/auth/code`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(codeRes.status, 200);
  const { code } = (await codeRes.json()) as { code: string };
  assert.ok(code.length >= 16);

  const firstExchange = await fetch(`${baseUrl}/?code=${encodeURIComponent(code)}`, {
    redirect: "manual",
  });
  assert.equal(firstExchange.status, 303, "first code exchange redirects with session cookie");
  assert.ok(firstExchange.headers.get("set-cookie")?.includes("reaper_session="));

  const replay = await fetch(`${baseUrl}/?code=${encodeURIComponent(code)}`, {
    redirect: "manual",
  });
  assert.equal(replay.status, 401, "replayed one-time auth code must return 401");

  // 6. /api/reveal blocks paths outside allowed roots (including /etc/passwd)
  const revealBad = await fetch(`${baseUrl}/api/reveal`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ path: "/etc/passwd" }),
  });
  assert.equal(revealBad.status, 400, "/api/reveal must reject /etc/passwd");

  const revealBadFolder = await fetch(`${baseUrl}/api/reveal`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ folder: "root" }),
  });
  assert.equal(revealBadFolder.status, 400, "/api/reveal must reject unknown folder token");

  // 7. /api/export/png validates PNG magic and never overwrites existing files
  const badPng = await fetch(`${baseUrl}/api/export/png`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: "evil.desktop",
      data_url: `data:image/png;base64,${Buffer.from("not-a-png").toString("base64")}`,
    }),
  });
  assert.equal(badPng.status, 400, "/api/export/png must reject non-PNG payloads");

  const fakeValidPng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("reaper-contract-test"),
  ]);
  const dataUrl = `data:image/png;base64,${fakeValidPng.toString("base64")}`;
  const exp1 = await fetch(`${baseUrl}/api/export/png`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ filename: "contract-shot.png", data_url: dataUrl }),
  });
  assert.equal(exp1.status, 200);
  const p1 = ((await exp1.json()) as { path: string }).path;

  const exp2 = await fetch(`${baseUrl}/api/export/png`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ filename: "contract-shot.png", data_url: dataUrl }),
  });
  assert.equal(exp2.status, 200);
  const p2 = ((await exp2.json()) as { path: string }).path;
  assert.notEqual(p1, p2, "second PNG export with same filename must not overwrite first");
  assert.ok(p2.endsWith("contract-shot-2.png"), `expected -2 suffix, got ${p2}`);

  // 8. CAS conflict returns 409 on stale revision
  const shotProject = {
    kind: "screenshot",
    id: "shot-cas-contract",
    revision: 0,
    title: "v1",
    created_at: new Date().toISOString(),
    image_path: p1,
    width: 100,
    height: 100,
    backdrop: {
      kind: "gradient",
      preset_id: "graphite",
      color_a: "#2A2A2E",
      color_b: "#18181B",
      color_c: "#0C0C0E",
      angle: 160,
      noise: 0.02,
      halftone: false,
    },
    frame: {
      padding: 48,
      radius: 18,
      shadow: 0.65,
      inset: 0,
      aspect: "16:9",
      browser_bar: false,
    },
    annotations: [],
  };
  const save1 = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify(shotProject),
  });
  assert.equal(save1.status, 200);
  const saved1 = (await save1.json()) as { revision: number };
  assert.equal(saved1.revision, 1);

  const save2 = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ ...shotProject, revision: 1, title: "v2" }),
  });
  assert.equal(save2.status, 200);

  const staleSave = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ ...shotProject, revision: 1, title: "stale" }),
  });
  assert.equal(staleSave.status, 409, "stale revision write must return 409 Conflict");

  console.log("✓ Ephemeral real-bridge contract suite passed (8/8 invariants verified)");
} finally {
  child.kill("SIGINT");
  await new Promise((resolve) => {
    child.once("exit", resolve);
    setTimeout(() => {
      child.kill("SIGKILL");
      resolve(undefined);
    }, 1500);
  });
  fs.rmSync(work, { recursive: true, force: true });
}
