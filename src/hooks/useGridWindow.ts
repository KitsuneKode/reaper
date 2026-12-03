import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Above this many cards the library mounts only the rows near the viewport. */
export const GRID_WINDOW_MIN = 200;
const OVERSCAN_ROWS = 2;
const FIRST_PAINT = { cols: 4, rowH: 320, top: 0, height: 1200 };

export interface GridSlice {
  start: number;
  end: number;
  padTop: number;
  padBottom: number;
}

/** The cards to mount for a viewport `top..top+height` over a grid of uniform rows. */
export function gridSlice(
  count: number,
  cols: number,
  rowH: number,
  top: number,
  height: number,
  overscan = OVERSCAN_ROWS,
): GridSlice {
  const c = Math.max(1, cols);
  const h = Math.max(1, rowH);
  const rows = Math.ceil(count / c);
  const first = Math.min(rows, Math.max(0, Math.floor(top / h) - overscan));
  const last = Math.min(rows, Math.max(first, Math.ceil((top + height) / h) + overscan));
  return {
    start: first * c,
    end: Math.min(count, last * c),
    padTop: first * h,
    padBottom: Math.max(0, (rows - last) * h),
  };
}

interface Memory {
  scrollTop: number;
  focusId: string | null;
}

const memory = new Map<string, Memory>();

function scrollerOf(list: HTMLElement | null): HTMLElement | null {
  return list?.closest<HTMLElement>(".scroll-y") ?? null;
}

/** Where the library was when a project was opened, so coming back lands on the same card. */
export function rememberGridPlace(key: string, list: HTMLElement | null, focusId: string) {
  memory.set(key, { scrollTop: scrollerOf(list)?.scrollTop ?? 0, focusId });
}

function measure(list: HTMLElement, scroller: HTMLElement) {
  const style = getComputedStyle(list);
  const cols = style.gridTemplateColumns.split(" ").filter(Boolean).length || 1;
  const card = list.querySelector<HTMLElement>(":scope > li");
  const gap = Number.parseFloat(style.rowGap) || 0;
  const rowH = card ? card.getBoundingClientRect().height + gap : FIRST_PAINT.rowH;
  const top = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top;
  return { cols, rowH, top, height: scroller.clientHeight };
}

/**
 * Windows a uniform card grid inside its scrolling ancestor once it holds more than
 * GRID_WINDOW_MIN cards, keeping ids as keys, and puts the scroll position and the
 * focused card back when the grid mounts again under the same `memoryKey`.
 */
export function useGridWindow({
  count,
  memoryKey,
  listRef,
  indexOf,
}: {
  count: number;
  memoryKey: string;
  listRef: RefObject<HTMLUListElement | null>;
  indexOf: (id: string) => number;
}): GridSlice {
  const windowed = count > GRID_WINDOW_MIN;
  const [view, setView] = useState(FIRST_PAINT);
  const restoreRef = useRef(memory.get(memoryKey) ?? null);
  const indexOfRef = useRef(indexOf);

  useEffect(() => {
    indexOfRef.current = indexOf;
  }, [indexOf]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const scroller = scrollerOf(list);
    if (!list || !scroller) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = measure(list, scroller);
      setView((cur) =>
        cur.cols === next.cols &&
        Math.abs(cur.rowH - next.rowH) < 0.5 &&
        Math.abs(cur.top - next.top) < 0.5 &&
        cur.height === next.height
          ? cur
          : next,
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const restore = restoreRef.current;
    if (restore) {
      scroller.scrollTop = restore.scrollTop;
    }
    update();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(list);
    ro.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", schedule);
      ro.disconnect();
    };
  }, [listRef]);

  const slice = windowed
    ? gridSlice(count, view.cols, view.rowH, view.top, view.height)
    : { start: 0, end: count, padTop: 0, padBottom: 0 };

  useEffect(() => {
    const restore = restoreRef.current;
    const list = listRef.current;
    const scroller = scrollerOf(list);
    if (!restore || !list || !scroller) return;
    if (restore.focusId === null) {
      restoreRef.current = null;
      return;
    }
    const i = indexOfRef.current(restore.focusId);
    if (i < 0) {
      restoreRef.current = null;
      return;
    }
    const card = list.querySelector<HTMLElement>(
      `[data-project-id="${CSS.escape(restore.focusId)}"] button`,
    );
    if (!card) return;
    if (Math.abs(scroller.scrollTop - restore.scrollTop) > 1)
      scroller.scrollTop = restore.scrollTop;
    card.focus({ preventScroll: true });
    restoreRef.current = null;
    memory.delete(memoryKey);
  });

  return slice;
}
