import { describe, expect, test } from "bun:test";
import { createStudioSync, mergeCatalog, type StudioSyncSnapshot } from "../src/lib/catalogSync";
import {
  createDemoScreenshotProject,
  createDemoVideoProject,
  isSampleProject,
} from "../src/lib/presets";
import type { ReaperProject } from "../src/lib/types";

function shot(id: string, title = id): ReaperProject {
  return { ...createDemoScreenshotProject(), id, title, image_path: `/tmp/${id}.png` };
}

const clean = { isDirty: () => false, isSample: isSampleProject };

describe("authoritative catalog merge", () => {
  test("an empty disk catalog removes the last real project", () => {
    const prev = [shot("a")];
    expect(mergeCatalog(prev, [], clean)).toEqual([]);
  });

  test("samples the viewer kept stay, real projects follow disk", () => {
    const sample = createDemoVideoProject();
    const prev = [shot("a"), sample];
    const out = mergeCatalog(prev, [shot("b")], clean);
    expect(out.map((p) => p.id)).toEqual(["b", sample.id]);
  });

  test("projects with unsaved edits keep the local version", () => {
    const local = shot("a", "local title");
    const out = mergeCatalog([local], [shot("a", "disk title")], {
      ...clean,
      isDirty: (id) => id === "a",
    });
    expect(out[0]!.title).toBe("local title");
  });

  test("a project in its undo window does not reappear", () => {
    const out = mergeCatalog([], [shot("a"), shot("b")], { ...clean, hiddenIds: new Set(["a"]) });
    expect(out.map((p) => p.id)).toEqual(["b"]);
  });
});

function setupSync(
  snaps: (StudioSyncSnapshot | null)[],
  refresh: (open: string | null) => Promise<void>,
) {
  let i = 0;
  const errors: unknown[] = [];
  const sync = createStudioSync({
    fetchSync: async () => snaps[Math.min(i++, snaps.length - 1)] ?? null,
    refresh,
    onError: (e) => errors.push(e),
  });
  return { sync, errors };
}

describe("studio live sync", () => {
  test("acknowledges seq only after refresh succeeds and retries after a failure", async () => {
    let fail = true;
    const opened: (string | null)[] = [];
    const { sync, errors } = setupSync(
      [
        { seq: 1, open_seq: 0, open_project: null },
        { seq: 2, open_seq: 0, open_project: null },
        { seq: 2, open_seq: 0, open_project: null },
      ],
      async (open) => {
        opened.push(open);
        if (fail) throw new Error("bridge busy");
      },
    );
    fail = false;
    await sync.start(null);
    expect(sync.acknowledged()).toEqual({ seq: 1, open_seq: 0 });
    fail = true;
    await sync.poll();
    expect(errors.length).toBe(1);
    expect(sync.acknowledged().seq).toBe(1);
    fail = false;
    await sync.poll();
    expect(sync.acknowledged().seq).toBe(2);
    expect(opened.length).toBe(3);
  });

  test("a new open_seq opens the requested project", async () => {
    const opened: (string | null)[] = [];
    const { sync } = setupSync(
      [
        { seq: 4, open_seq: 1, open_project: "old" },
        { seq: 4, open_seq: 2, open_project: "fresh" },
      ],
      async (open) => {
        opened.push(open);
      },
    );
    await sync.start("from-url");
    await sync.poll();
    expect(opened).toEqual(["from-url", "fresh"]);
    expect(sync.acknowledged()).toEqual({ seq: 4, open_seq: 2 });
  });

  test("unchanged sequence numbers do not refresh", async () => {
    let n = 0;
    const { sync } = setupSync([{ seq: 1, open_seq: 1, open_project: null }], async () => {
      n += 1;
    });
    await sync.start(null);
    await sync.poll();
    await sync.poll();
    expect(n).toBe(1);
  });
});
