import { describe, expect, test } from "bun:test";
import { createSeekQueue } from "../src/editor/video/seekQueue";

function harness() {
  const frames: (() => void)[] = [];
  const seeks: number[] = [];
  const previews: number[] = [];
  let busy = false;
  const q = createSeekQueue({
    frame: (cb) => frames.push(cb),
    cancelFrame: (id) => {
      frames[id - 1] = () => {};
    },
    busy: () => busy,
    seek: (ms) => seeks.push(ms),
    preview: (ms) => previews.push(ms),
  });
  const runFrame = () => {
    const due = frames.splice(0);
    for (const f of due) f();
  };
  return { q, seeks, previews, runFrame, setBusy: (b: boolean) => (busy = b) };
}

describe("scrub seek queue", () => {
  test("many pointer moves in one frame make one seek, to the newest target", () => {
    const h = harness();
    for (let ms = 0; ms < 1000; ms += 4) h.q.request(ms);
    expect(h.seeks).toEqual([]);
    h.runFrame();
    expect(h.seeks).toEqual([996]);
  });

  test("while a seek is decoding, no new seek is issued; the line follows; the newest lands after", () => {
    const h = harness();
    h.q.request(100);
    h.runFrame();
    h.setBusy(true);
    h.q.request(200);
    h.runFrame();
    h.q.request(300);
    h.runFrame();
    expect(h.seeks).toEqual([100]);
    expect(h.previews).toEqual([200, 300]);
    h.setBusy(false);
    h.runFrame();
    expect(h.seeks).toEqual([100, 300]);
  });

  test("releasing the pointer lands the last target at once", () => {
    const h = harness();
    h.q.request(500);
    h.q.flush();
    expect(h.seeks).toEqual([500]);
    h.runFrame();
    expect(h.seeks).toEqual([500]);
  });
});
