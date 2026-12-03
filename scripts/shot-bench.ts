#!/usr/bin/env bun
/**
 * Times the screenshot editor's preview in headless Chrome on the lab page, at 2560×1600 in a
 * 1400×900 stage at device pixel ratio 1.333 (a laptop panel). Not part of the gate: numbers
 * depend on the machine; compare runs on the same one.
 *
 *   bun run scripts/shot-bench.ts
 *
 * Method. Vsync and the frame cap are off, so a frame takes as long as its work. Each
 * interaction applies one change per animation frame (React flushed synchronously) and records
 * the interval between frames, which covers the JS, the paint and the compositor; `js` is the
 * script part alone. `open` is mount to first painted preview. `encode` is compose plus PNG
 * encode of the saved picture. `redact` is the longest frame after a 5120-wide blur or
 * pixelate redaction is added (the hitch, if any). p50/p95 over the runs, warm-up dropped.
 */
import path from "node:path";
import { chromium } from "playwright-core";
import { startLab } from "./shot-lab-host";

const ROOT = path.resolve(import.meta.dir, "..");
const chrome = process.env.REAPER_E2E_CHROME ?? "/usr/bin/google-chrome-stable";

const MARKS = [
  { id: "a1", kind: "rect", x1: 0.2, y1: 0.2, x2: 0.5, y2: 0.5, color: "#F5A524", stroke_width: 4 },
  {
    id: "a2",
    kind: "arrow",
    x1: 0.6,
    y1: 0.7,
    x2: 0.45,
    y2: 0.45,
    color: "#FF453A",
    stroke_width: 4,
  },
  {
    id: "a3",
    kind: "text",
    x1: 0.55,
    y1: 0.2,
    x2: 0.55,
    y2: 0.2,
    color: "#9D8CF0",
    stroke_width: 4,
    text: "Merge checks passed",
  },
  {
    id: "a4",
    kind: "step",
    x1: 0.2,
    y1: 0.2,
    x2: 0.2,
    y2: 0.2,
    color: "#F5A524",
    stroke_width: 4,
    step_number: 1,
  },
  {
    id: "a5",
    kind: "ellipse",
    x1: 0.7,
    y1: 0.6,
    x2: 0.9,
    y2: 0.8,
    color: "#7FBF7A",
    stroke_width: 6,
  },
];

const project = (width: number, height: number) => ({
  kind: "screenshot",
  id: "bench",
  title: "Bench",
  created_at: new Date(0).toISOString(),
  image_path: "/bench/shot.png",
  width,
  height,
  backdrop: {
    kind: "gradient",
    color_a: "#1f294a",
    color_b: "#3f5fb5",
    color_c: "#bbcce0",
    angle: 135,
    image_path: null,
    image_blur: 0,
  },
  frame: { padding: 96, radius: 14, shadow: 0.55, inset: 0, aspect: "auto", browser_bar: false },
  annotations: MARKS,
  crop: null,
});

function quantile(xs: number[], p: number) {
  const s = xs.toSorted((a, b) => a - b);
  return +(s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0).toFixed(1);
}
const summary = (xs: number[]) => ({ p50: quantile(xs, 0.5), p95: quantile(xs, 0.95) });

type Lab = Record<string, (...a: unknown[]) => Promise<Record<string, number>>>;

const lab = await startLab(ROOT);
const browser = await chromium.launch({
  executablePath: chrome,
  args: ["--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1000 },
    deviceScaleFactor: 1.333,
  });
  await page.goto(`${lab.url}/tests/browser/shot-lab.html`);
  await page.waitForFunction(() => "labReady" in window, null, { timeout: 60_000 });
  const call = (name: string, ...args: unknown[]) =>
    page.evaluate(
      ([n, a]) => (window as unknown as { lab: Lab }).lab[n as string]!(...(a as unknown[])),
      [name, args] as const,
    );
  const mount = (w: number, h: number) => call("mount", project(w, h), { w: 1400, h: 900 });
  const rows: [string, unknown][] = [];

  const opens: number[] = [];
  for (let i = 0; i < 14; i++) opens.push((await mount(2560, 1600)).openMs ?? 0);
  rows.push(["open 2560", summary(opens.slice(2))]);
  await call("takeJs");
  for (const k of ["padding", "radius", "shadow", "backdrop"]) {
    const f = await call("slider", k);
    rows.push([`slider ${k}`, { ...f, js: await call("takeJs") }]);
  }
  for (const k of ["dragMark", "drawPen"]) {
    const f = await call(k);
    rows.push([k, { ...f, js: await call("takeJs") }]);
  }
  for (const [w, h, n] of [
    [2560, 1600, 8],
    [5120, 1440, 6],
  ] as const) {
    await mount(w, h);
    const xs: number[] = [];
    for (let i = 0; i < n; i++) xs.push((await call("exportPng")).ms ?? 0);
    rows.push([`encode ${w}`, summary(xs.slice(1))]);
  }
  const hitch: number[] = [];
  for (let i = 0; i < 5; i++) {
    for (const style of ["pixelate", "blur"]) {
      await mount(5120, 1440);
      hitch.push(Number(await call("addRedaction", style)));
    }
  }
  rows.push(["redact 5120", summary(hitch)]);
  for (const [k, v] of rows) process.stdout.write(`${k.padEnd(16)} ${JSON.stringify(v)}\n`);
} finally {
  await browser.close();
  lab.stop();
}
