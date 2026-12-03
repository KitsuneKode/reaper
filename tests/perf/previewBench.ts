/**
 * Preview responsiveness, measured in headless Chrome against a running studio. Not part of
 * the gate: numbers depend on the machine, so compare runs on the same one.
 *
 *   BENCH_URL=http://127.0.0.1:5173/ bun tests/perf/previewBench.ts
 *   BENCH_URL=http://127.0.0.1:<bridge>/ BENCH_TOKEN_FILE=<run>/reaper/bridge.token \
 *     bun tests/perf/previewBench.ts            # a real take through an isolated bridge
 *
 * It opens the first recording (or the one titled BENCH_TITLE) and reports:
 * - seek: a click on the timeline until the main video has the frame and the next paint;
 * - frame step: → until the stepped frame is decoded and painted;
 * - scrub: pointer moves at 250 Hz for 2 s; media seeks issued, frames shown, input-to-photon
 *   (the pointer event behind a decoded frame until the paint that shows it) and the age of
 *   the frame on screen sampled every animation frame (counts a frozen picture too);
 * - long tasks over 30 s of playback, and frames the video element dropped.
 */
import { chromium, type Page } from "playwright-core";

const url = process.env.BENCH_URL;
const chrome = process.env.REAPER_E2E_CHROME ?? "/usr/bin/google-chrome-stable";
const playMs = Number(process.env.BENCH_PLAY_MS ?? 30_000);

function pct(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? Number.NaN;
}

const round = (n: number) => Math.round(n * 10) / 10;

async function authCode(base: string, tokenFile: string): Promise<string> {
  const token = (await Bun.file(tokenFile).text()).trim();
  const res = await fetch(new URL("/api/auth/code", base), {
    method: "POST",
    headers: { "X-Reaper-Token": token, "Content-Type": "application/json" },
    body: "{}",
  });
  const body = (await res.json()) as { code?: string };
  if (!body.code) throw new Error("the bridge did not issue a sign-in code");
  return body.code;
}

/** Wraps the media element's currentTime setter so every seek is logged with its cause. */
function instrument() {
  const w = window as unknown as Record<string, unknown>;
  const log = { sets: [] as { t: number; input: number }[], seeked: [] as number[] };
  let lastInput = 0;
  addEventListener("pointermove", (e) => (lastInput = e.timeStamp), { capture: true });
  addEventListener("pointerdown", (e) => (lastInput = e.timeStamp), { capture: true });
  addEventListener("keydown", (e) => (lastInput = e.timeStamp), { capture: true });
  const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
    get(this: HTMLMediaElement) {
      return desc?.get?.call(this);
    },
    set(this: HTMLMediaElement, v: number) {
      if (this.dataset.benchMain !== undefined) {
        log.sets.push({ t: performance.now(), input: lastInput });
      }
      desc?.set?.call(this, v);
    },
  });
  w.__bench = log;
}

/** Marks the preview's main video; builds before `data-preview` get the largest one. */
async function mainVideo(page: Page) {
  await page.waitForFunction(() => {
    const marked = document.querySelector<HTMLVideoElement>('video[data-preview="main"]');
    const loaded = [...document.querySelectorAll("video")].filter((v) => v.readyState >= 2);
    const v =
      marked ??
      loaded.toSorted((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0];
    if (!v || v.readyState < 2) return false;
    v.dataset.benchMain = "";
    return true;
  });
}

async function seekLatencies(page: Page, n: number): Promise<number[]> {
  const box = await page.locator(".ve-tl-content").boundingBox();
  if (!box) throw new Error("no timeline");
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = box.x + box.width * (0.05 + ((i * 0.37) % 0.9));
    const wait = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const v = document.querySelector<HTMLVideoElement>("video[data-bench-main]");
          const t0 = performance.now();
          if (!v) return resolve(Number.NaN);
          v.addEventListener(
            "seeked",
            () => requestAnimationFrame(() => resolve(performance.now() - t0)),
            {
              once: true,
            },
          );
        }),
    );
    await page.mouse.click(x, box.y + 8);
    out.push(await wait);
  }
  return out;
}

async function frameSteps(page: Page, n: number): Promise<number[]> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const wait = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const v = document.querySelector<HTMLVideoElement>("video[data-bench-main]");
          const t0 = performance.now();
          if (!v) return resolve(Number.NaN);
          v.addEventListener(
            "seeked",
            () => requestAnimationFrame(() => resolve(performance.now() - t0)),
            {
              once: true,
            },
          );
        }),
    );
    await page.keyboard.press("ArrowRight");
    out.push(await wait);
  }
  return out;
}

async function scrub(page: Page) {
  const box = await page.locator(".ve-tl-content").boundingBox();
  if (!box) throw new Error("no timeline");
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const log = w.__bench as { sets: { t: number; input: number }[]; seeked: number[] };
    log.sets.length = 0;
    log.seeked.length = 0;
    const ages: number[] = [];
    const state = { on: false, shown: 0, ages };
    w.__scrub = state;
    const v = document.querySelector<HTMLVideoElement>("video[data-bench-main]");
    v?.addEventListener("seeked", () => {
      const cause = log.sets.at(-1);
      requestAnimationFrame((t) => {
        log.seeked.push(t);
        if (cause) state.shown = Math.max(state.shown, cause.input);
      });
    });
    const sample = (t: number) => {
      if (!state.on) return;
      if (state.shown) ages.push(t - state.shown);
      requestAnimationFrame(sample);
    };
    addEventListener(
      "pointerdown",
      (e) => {
        state.on = true;
        state.shown = e.timeStamp;
        requestAnimationFrame(sample);
      },
      { capture: true, once: true },
    );
    addEventListener("pointerup", () => (state.on = false), { capture: true, once: true });
  });
  const y = box.y + 8;
  await page.mouse.move(box.x + 4, y);
  await page.mouse.down();
  const steps = 500;
  const t0 = Date.now();
  for (let i = 0; i < steps; i++) {
    await page.mouse.move(box.x + 4 + ((box.width - 8) * i) / steps, y);
    const due = t0 + (i + 1) * 4;
    const wait = due - Date.now();
    if (wait > 0) await Bun.sleep(wait);
  }
  await page.mouse.up();
  await Bun.sleep(600);
  return page.evaluate(() => {
    const w = window as unknown as {
      __bench: { sets: { t: number; input: number }[]; seeked: number[] };
      __scrub: { ages: number[] };
    };
    const log = w.__bench;
    const photons: number[] = [];
    for (const paint of log.seeked) {
      const cause = log.sets.findLast((s) => s.t <= paint);
      if (cause) photons.push(paint - cause.input);
    }
    return { seeks: log.sets.length, frames: log.seeked.length, photons, ages: w.__scrub.ages };
  });
}

async function playback(page: Page, ms: number) {
  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push(e.duration);
    }).observe({ type: "longtask", buffered: false });
  });
  const box = await page.locator(".ve-tl-content").boundingBox();
  if (box) await page.mouse.click(box.x + 1, box.y + 8);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await page.waitForFunction(
    () => document.querySelector<HTMLVideoElement>("video[data-bench-main]")?.paused === false,
    undefined,
    { timeout: 5000 },
  );
  const before = await page.evaluate(() => {
    const v = document.querySelector<HTMLVideoElement>("video[data-bench-main]");
    const q = v?.getVideoPlaybackQuality?.();
    return q ? { dropped: q.droppedVideoFrames, total: q.totalVideoFrames } : null;
  });
  await Bun.sleep(ms);
  const after = await page.evaluate(() => {
    const v = document.querySelector<HTMLVideoElement>("video[data-bench-main]");
    const q = v?.getVideoPlaybackQuality?.() ?? null;
    return {
      q: q && { dropped: q.droppedVideoFrames, total: q.totalVideoFrames },
      long: (window as unknown as { __long: number[] }).__long,
    };
  });
  await page.keyboard.press("Space");
  return {
    longTasks: after.long.length,
    longTaskMs: round(after.long.reduce((a, b) => a + b, 0)),
    worstLongTaskMs: round(Math.max(0, ...after.long)),
    droppedFrames: after.q && before ? after.q.dropped - before.dropped : null,
    decodedFrames: after.q && before ? after.q.total - before.total : null,
  };
}

async function main() {
  if (!url) {
    process.stdout.write("Set BENCH_URL to a running studio (see the header of this file).\n");
    return;
  }
  const browser = await chromium.launch({
    executablePath: chrome,
    args: ["--autoplay-policy=no-user-gesture-required", "--disable-background-networking"],
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await ctx.addInitScript(() => {
      localStorage.setItem("reaper:tour:library", "done");
      localStorage.setItem("reaper:tour:editor", "done");
    });
    await ctx.addInitScript(instrument);
    const page = await ctx.newPage();
    const tokenFile = process.env.BENCH_TOKEN_FILE;
    const target = new URL(url);
    if (tokenFile) target.searchParams.set("code", await authCode(url, tokenFile));
    await page.goto(target.toString());
    const title = process.env.BENCH_TITLE;
    await (
      title
        ? page.getByRole("button", { name: `Open ${title}`, exact: true })
        : page.locator(".rec-poster").first()
    ).click();
    await page.locator(".ve-tl-content").waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll("video")].some((v) => v.readyState >= 2),
    );
    await Bun.sleep(1500);
    await mainVideo(page);

    const seeks = await seekLatencies(page, 40);
    const steps = await frameSteps(page, 40);
    const sweep = await scrub(page);
    const play = await playback(page, playMs);
    const report = {
      url: url.replace(/code=[^&]+/, "code=…"),
      seekMs: { p50: round(pct(seeks, 50)), p95: round(pct(seeks, 95)) },
      frameStepMs: { p50: round(pct(steps, 50)), p95: round(pct(steps, 95)) },
      scrub: {
        seeksIssued: sweep.seeks,
        framesShown: sweep.frames,
        inputToPhotonMs: { p50: round(pct(sweep.photons, 50)), p95: round(pct(sweep.photons, 95)) },
        shownFrameAgeMs: { p50: round(pct(sweep.ages, 50)), p95: round(pct(sweep.ages, 95)) },
      },
      playback: { seconds: playMs / 1000, ...play },
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await browser.close();
  }
}

await main();
