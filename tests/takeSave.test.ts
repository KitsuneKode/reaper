import { describe, expect, test } from "bun:test";
import { memoryTakeStore, type PendingTake } from "../src/lib/pendingTakes";
import { saveTake, type TakeSaveDeps } from "../src/editor/video/takeSave";
import type { NewTake } from "../src/editor/video/voiceover";

function pending(): PendingTake {
  return {
    id: "vo-1",
    projectId: "p1",
    blob: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }),
    start_ms: 1200,
    duration_ms: 2000,
    created: 1,
  };
}

function harness(failures: { upload?: number; flush?: number } = {}) {
  const store = memoryTakeStore();
  const project: NewTake[] = [];
  const calls = { upload: 0, flush: 0, commit: 0 };
  const deps: TakeSaveDeps = {
    store,
    upload: async () => {
      calls.upload += 1;
      if (calls.upload <= (failures.upload ?? 0)) throw new Error("network");
      return "/media/p1.vo-1.webm";
    },
    hasTake: (id) => project.some((t) => t.id === id),
    commit: (t) => {
      calls.commit += 1;
      project.push(t);
    },
    flush: async () => {
      calls.flush += 1;
      if (calls.flush <= (failures.flush ?? 0)) throw new Error("save failed");
    },
  };
  return { store, project, calls, deps };
}

describe("saving a take", () => {
  test("a clean save uploads once, commits once and forgets the local copy", async () => {
    const h = harness();
    await saveTake(pending(), h.deps);
    expect(h.calls).toEqual({ upload: 1, flush: 1, commit: 1 });
    expect(h.project[0]).toEqual({
      id: "vo-1",
      path: "/media/p1.vo-1.webm",
      start_ms: 1200,
      duration_ms: 2000,
    });
    expect(await h.store.list("p1")).toEqual([]);
  });

  test("a failed upload keeps the take locally and a retry finishes it", async () => {
    const h = harness({ upload: 1 });
    const take = pending();
    await expect(saveTake(take, h.deps)).rejects.toThrow("network");
    expect((await h.store.list("p1")).map((t) => t.id)).toEqual(["vo-1"]);
    expect(h.project).toEqual([]);
    await saveTake(take, h.deps);
    expect(h.calls.upload).toBe(2);
    expect(h.project).toHaveLength(1);
    expect(await h.store.list("p1")).toEqual([]);
  });

  test("a failed project save keeps the upload and never adds the take twice", async () => {
    const h = harness({ flush: 1 });
    const take = pending();
    await saveTake(take, h.deps).catch(() => undefined);
    const kept = await h.store.list("p1");
    expect(kept[0]?.path).toBe("/media/p1.vo-1.webm");
    await saveTake(take, h.deps);
    expect(h.calls).toEqual({ upload: 1, flush: 2, commit: 1 });
    expect(await h.store.list("p1")).toEqual([]);
  });
});
