export interface SeekQueueDeps {
  frame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
  /** True while the main video is still decoding the last seek. */
  busy: () => boolean;
  seek: (ms: number) => void;
  /** Moves the playhead line only, while a seek is still in flight. */
  preview: (ms: number) => void;
}

export interface SeekQueue {
  request: (ms: number) => void;
  flush: () => void;
  cancel: () => void;
}

/**
 * Scrub input arrives at the pointer's rate (125-1000 Hz). This keeps the newest target
 * and issues at most one media seek per animation frame, and none while the previous one
 * is still decoding, so seeks never stack; the playhead line still follows every frame.
 */
export function createSeekQueue(deps: SeekQueueDeps): SeekQueue {
  let pending: number | null = null;
  let id = 0;
  const tick = () => {
    id = 0;
    if (pending === null) return;
    if (deps.busy()) {
      deps.preview(pending);
      id = deps.frame(tick);
      return;
    }
    const ms = pending;
    pending = null;
    deps.seek(ms);
  };
  const stop = () => {
    if (id) deps.cancelFrame(id);
    id = 0;
  };
  return {
    request(ms) {
      pending = ms;
      if (!id) id = deps.frame(tick);
    },
    flush() {
      stop();
      if (pending === null) return;
      const ms = pending;
      pending = null;
      deps.seek(ms);
    },
    cancel() {
      stop();
      pending = null;
    },
  };
}
