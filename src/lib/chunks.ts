export const loadVideoEditor = () => import("../editor/VideoEditor");
export const loadScreenshotEditor = () => import("../editor/ScreenshotEditor");
export const loadCommandMenu = () => import("../components/CommandMenu");

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

export function whenIdle(task: () => void, timeout = 1500): () => void {
  const w = window as IdleWindow;
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(task, { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, 300);
  return () => window.clearTimeout(id);
}

export function warmStudioChunks(): () => void {
  return whenIdle(() => {
    void loadVideoEditor();
    void loadScreenshotEditor();
    void loadCommandMenu();
  });
}
