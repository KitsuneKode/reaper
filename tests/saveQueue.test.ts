import { describe, expect, test } from "bun:test";
import { createSaveQueue, type SaveOptions } from "../src/lib/saveQueue";

interface Doc {
  id: string;
  revision?: number;
  body: string;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function harness() {
  const calls: {
    doc: Doc;
    opts: SaveOptions;
    done: ReturnType<typeof deferred<{ revision?: number }>>;
  }[] = [];
  let inflight = 0;
  let maxInflight = 0;
  const queue = createSaveQueue<Doc>({
    debounceMs: 0,
    save: (doc, opts) => {
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      const done = deferred<{ revision?: number }>();
      calls.push({ doc, opts, done });
      return done.promise.finally(() => {
        inflight -= 1;
      });
    },
  });
  const settleCall = async (i: number, revision: number) => {
    while (!calls[i]) await Promise.resolve();
    calls[i]!.done.resolve({ revision });
  };
  return { queue, calls, settleCall, maxInflight: () => maxInflight };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("sequential autosave queue", () => {
  test("edit B arriving while save A is in flight is saved after A, with A's revision, without deadlock", async () => {
    const h = harness();
    h.queue.setRevision("p", 1);
    h.queue.schedule({ id: "p", body: "A" });
    const first = h.queue.flush("p");
    await tick();
    expect(h.calls.length).toBe(1);
    h.queue.schedule({ id: "p", body: "B" });
    const second = h.queue.flush("p");
    expect(second).toBe(first);
    await h.settleCall(0, 2);
    await h.settleCall(1, 3);
    const rev = await Promise.race([
      first,
      new Promise((_, rej) => setTimeout(() => rej(new Error("deadlock")), 500)),
    ]);
    expect(rev).toBe(3);
    expect(h.calls.map((c) => c.doc.body)).toEqual(["A", "B"]);
    expect(h.calls[0]!.opts.expectedRevision).toBe(1);
    expect(h.calls[1]!.opts.expectedRevision).toBe(2);
    expect(h.maxInflight()).toBe(1);
    expect(h.queue.isDirty("p")).toBe(false);
  });

  test("only the newest pending edit is written after the in-flight one", async () => {
    const h = harness();
    h.queue.schedule({ id: "p", body: "A" });
    const run = h.queue.flush("p");
    await tick();
    h.queue.schedule({ id: "p", body: "B" });
    h.queue.schedule({ id: "p", body: "C" });
    await h.settleCall(0, 1);
    await h.settleCall(1, 2);
    await run;
    expect(h.calls.map((c) => c.doc.body)).toEqual(["A", "C"]);
  });

  test("pagehide keepalive flushing goes through the same serialized queue", async () => {
    const h = harness();
    h.queue.schedule({ id: "p", body: "A" });
    const run = h.queue.flush("p");
    await tick();
    h.queue.schedule({ id: "p", body: "B" });
    void h.queue.flushAll({ keepalive: true });
    await tick();
    expect(h.calls.length).toBe(1);
    await h.settleCall(0, 5);
    await h.settleCall(1, 6);
    await run;
    expect(h.calls[1]!.opts.keepalive).toBe(true);
    expect(h.calls[1]!.opts.expectedRevision).toBe(5);
    expect(h.maxInflight()).toBe(1);
  });

  test("a failed write keeps the edit for retry, and a newer edit supersedes it", async () => {
    const h = harness();
    h.queue.schedule({ id: "p", body: "A" });
    const run = h.queue.flush("p");
    await tick();
    h.calls[0]!.done.reject(new Error("offline"));
    await expect(run).rejects.toThrow("offline");
    expect(h.queue.isDirty("p")).toBe(true);
    const retry = h.queue.flush("p");
    await h.settleCall(1, 9);
    expect(await retry).toBe(9);
    expect(h.calls[1]!.doc.body).toBe("A");
  });

  test("schedule debounces into one write and cancel drops the edit", async () => {
    const h = harness();
    h.queue.schedule({ id: "p", body: "A" });
    h.queue.schedule({ id: "p", body: "B" });
    await tick();
    await h.settleCall(0, 1);
    await tick();
    expect(h.calls.map((c) => c.doc.body)).toEqual(["B"]);
    h.queue.schedule({ id: "p", body: "C" });
    h.queue.cancel("p");
    await tick();
    expect(h.calls.length).toBe(1);
    expect(await h.queue.flush("p")).toBe(1);
  });
});
