import { afterEach, describe, expect, test } from "bun:test";
import { openFolderTarget } from "../src/hooks/useRevealInFiles";
import { revealFolder } from "../src/lib/bridge";

const realFetch = globalThis.fetch;

function fakeFetch(failPaths: boolean) {
  const bodies: unknown[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    bodies.push(body);
    const ok = !(failPaths && "path" in body);
    return new Response(JSON.stringify(ok ? { ok: true } : { error: "gone" }), {
      status: ok ? 200 : 404,
    });
  }) as typeof fetch;
  return bodies;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("revealing library folders", () => {
  test("revealFolder names the folder, never a path", async () => {
    const bodies = fakeFetch(false);
    await revealFolder("screenshots");
    expect(bodies).toEqual([{ folder: "screenshots" }]);
  });

  test("a missing file falls back to its folder", async () => {
    const bodies = fakeFetch(true);
    await openFolderTarget({ folder: "exports", path: "/home/me/Videos/Reaper/gone.mp4" });
    expect(bodies).toEqual([{ path: "/home/me/Videos/Reaper/gone.mp4" }, { folder: "exports" }]);
  });

  test("no known file opens the folder directly", async () => {
    const bodies = fakeFetch(false);
    await openFolderTarget({ folder: "exports", path: null });
    expect(bodies).toEqual([{ folder: "exports" }]);
  });
});
