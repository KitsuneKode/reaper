import { describe, expect, test } from "bun:test";
import {
  applyEvent,
  type BridgeExportEvent,
  type ExportJob,
  INTERRUPTED,
  KEEP_FINISHED,
  nextToStart,
  parseJobs,
  prune,
  reconcile,
  STALE,
} from "../src/lib/exportJobs";
import { ExportQueue, type ExportQueueDeps } from "../src/lib/exportQueue";

const job = (over: Partial<ExportJob> = {}): ExportJob => ({
  id: "j1",
  projectId: "p1",
  title: "Take",
  preset: "share",
  options: { preset: "share", fps: 60 },
  status: "queued",
  queuedAt: 1,
  ...over,
});

const progress = (percent: number) => ({ percent, stage: "video", frame: 1, eta_ms: 4000 });

describe("export jobs", () => {
  test("one runs at a time, oldest first", () => {
    const a = job({ id: "a", queuedAt: 2 });
    const b = job({ id: "b", queuedAt: 1 });
    expect(nextToStart([a, b])?.id).toBe("b");
    expect(nextToStart([a, { ...b, status: "running" }])).toBeNull();
  });

  test("events reach only the job with that bridge number", () => {
    const running = job({ status: "running", bridgeJob: 41 });
    const other = applyEvent([running], { job: 40, active: true, progress: progress(50) });
    expect(other[0]?.percent).toBeUndefined();
    const mine = applyEvent([running], { job: 41, active: true, progress: progress(50) });
    expect(mine[0]?.percent).toBe(50);
    const back = applyEvent(mine, { job: 41, active: true, progress: progress(20) });
    expect(back[0]?.percent).toBe(50);
  });

  test("an outcome ends the job with what to do next", () => {
    const running = [job({ status: "running", bridgeJob: 7 })];
    const done = applyEvent(running, {
      job: 7,
      active: false,
      outcome: "done",
      output_path: "/v/out.mp4",
      size_bytes: 9,
    })[0];
    expect(done?.status).toBe("done");
    expect(done?.outputPath).toBe("/v/out.mp4");
    const consent = applyEvent(running, {
      job: 7,
      active: false,
      outcome: "needs_consent",
      fallback_gaps: [{ id: "tilt", label: "3D tilt" }],
    })[0];
    expect(consent?.status).toBe("needs-consent");
    expect(consent?.gaps?.[0]?.label).toBe("3D tilt");
  });

  test("after a reconnect, a job the bridge no longer knows is interrupted", () => {
    const running = [job({ status: "running", bridgeJob: 7 })];
    const status: BridgeExportEvent = { job: 8, active: true, project_id: "p2" };
    expect(reconcile(running, status, 5)[0]).toMatchObject({
      status: "failed",
      error: INTERRUPTED,
    });
    const same: BridgeExportEvent = {
      job: 7,
      active: false,
      project_id: "p1",
      outcome: "cancelled",
    };
    expect(reconcile(running, same, 5)[0]?.status).toBe("cancelled");
    const live: BridgeExportEvent = {
      job: 7,
      active: true,
      project_id: "p1",
      progress: progress(42),
    };
    expect(reconcile(running, live, 5)[0]).toMatchObject({ status: "running", percent: 42 });
  });

  test("the last 20 finished jobs are kept, and every waiting one", () => {
    const finished = Array.from({ length: 30 }, (_, i) =>
      job({ id: `f${i}`, status: "done", finishedAt: i }),
    );
    const kept = prune([...finished, job({ id: "q" })]);
    expect(kept.filter((j) => j.status === "done")).toHaveLength(KEEP_FINISHED);
    expect(kept.some((j) => j.id === "f29")).toBe(true);
    expect(kept.some((j) => j.id === "f0")).toBe(false);
    expect(kept.some((j) => j.id === "q")).toBe(true);
    expect(parseJobs(JSON.stringify(kept))).toHaveLength(KEEP_FINISHED + 1);
    expect(parseJobs("not json")).toEqual([]);
    expect(parseJobs(JSON.stringify([{ id: 3 }]))).toEqual([]);
  });
});

const ignore = () => {};

function fakeDeps(over: Partial<ExportQueueDeps> = {}) {
  let stored: string | null = null;
  let onEvent: (ev: BridgeExportEvent) => void = ignore;
  let onOpen: () => void = ignore;
  const started: { projectId: string; revision?: number; accept: boolean }[] = [];
  const cancelled: number[] = [];
  let seq = 0;
  let nextJob = 100;
  let now = 1000;
  const deps: ExportQueueDeps = {
    start: async (projectId, _options, revision, accept) => {
      started.push({ projectId, revision, accept });
      return { job: nextJob++ };
    },
    cancel: async (j) => {
      cancelled.push(j);
      return { cancelled: true };
    },
    status: async () => ({ job: nextJob - 1, active: true, project_id: "p1" }),
    subscribe: (ev, open) => {
      onEvent = ev;
      onOpen = open;
      return () => {};
    },
    flush: async () => 12,
    load: () => stored,
    save: (raw) => {
      stored = raw;
    },
    now: () => now++,
    newId: () => `id${seq++}`,
    ...over,
  };
  return {
    deps,
    started,
    cancelled,
    emit: (ev: BridgeExportEvent) => onEvent(ev),
    open: () => onOpen(),
    stored: () => stored,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the export queue", () => {
  test("exports run one after another with the revision captured at enqueue", async () => {
    const f = fakeDeps();
    const q = new ExportQueue(f.deps);
    await q.enqueue({
      projectId: "p1",
      title: "A",
      preset: "share",
      options: { preset: "share", fps: 60 },
    });
    await q.enqueue({
      projectId: "p2",
      title: "B",
      preset: "gif",
      options: { preset: "gif", fps: 30 },
    });
    await settle();
    expect(f.started).toEqual([{ projectId: "p1", revision: 12, accept: false }]);
    expect(q.snapshot().map((j) => j.status)).toEqual(["running", "queued"]);
    f.emit({ job: 100, active: false, outcome: "done", output_path: "/a.mp4", project_id: "p1" });
    await settle();
    await settle();
    expect(f.started.map((s) => s.projectId)).toEqual(["p1", "p2"]);
    expect(q.snapshot().find((j) => j.projectId === "p1")?.status).toBe("done");
  });

  test("cancel names the bridge job; a queued job just leaves the queue", async () => {
    const f = fakeDeps();
    const q = new ExportQueue(f.deps);
    const a = await q.enqueue({
      projectId: "p1",
      title: "A",
      preset: "share",
      options: { preset: "share", fps: 60 },
    });
    const b = await q.enqueue({
      projectId: "p2",
      title: "B",
      preset: "share",
      options: { preset: "share", fps: 60 },
    });
    await settle();
    await q.cancel(b.id);
    expect(q.snapshot().find((j) => j.id === b.id)?.status).toBe("cancelled");
    await q.cancel(a.id);
    expect(f.cancelled).toEqual([100]);
    expect(q.snapshot().find((j) => j.id === a.id)?.cancelling).toBe(true);
  });

  test("jobs survive a restart, and a reconnect settles the running one", async () => {
    const f = fakeDeps();
    const q = new ExportQueue(f.deps);
    await q.enqueue({
      projectId: "p1",
      title: "A",
      preset: "share",
      options: { preset: "share", fps: 60 },
    });
    await settle();
    const again = new ExportQueue({
      ...f.deps,
      status: async () => ({
        job: 100,
        active: false,
        project_id: "p1",
        outcome: "failed",
        error: "disk full",
      }),
    });
    expect(again.snapshot()[0]?.status).toBe("running");
    await again.reconcile();
    expect(again.snapshot()[0]).toMatchObject({ status: "failed", error: "disk full" });
  });

  test("a stale revision fails with a retry that exports the current version", async () => {
    const err = Object.assign(new Error("stale project revision before export"), { status: 409 });
    const f = fakeDeps({
      start: async () => {
        throw err;
      },
    });
    const q = new ExportQueue(f.deps);
    await q.enqueue({
      projectId: "p1",
      title: "A",
      preset: "share",
      options: { preset: "share", fps: 60 },
    });
    await settle();
    expect(q.snapshot()[0]).toMatchObject({ status: "failed", error: STALE });
  });

  test("another client's export makes ours wait, not fail", async () => {
    let busy = true;
    const f = fakeDeps({
      start: async () => {
        if (busy)
          throw Object.assign(new Error("Another export is still running; wait for it"), {
            status: 409,
          });
        return { job: 5 };
      },
      status: async () => ({ job: 5, active: true, project_id: "p1" }),
    });
    const q = new ExportQueue(f.deps);
    await q.enqueue({
      projectId: "p1",
      title: "A",
      preset: "share",
      options: { preset: "share", fps: 60 },
    });
    await settle();
    expect(q.snapshot()[0]?.status).toBe("queued");
    busy = false;
    f.emit({ job: 4, active: false, outcome: "done", project_id: "other" });
    await settle();
    await settle();
    expect(q.snapshot()[0]).toMatchObject({ status: "running", bridgeJob: 5 });
  });
});
