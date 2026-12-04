import { type RefObject, useEffect, useState } from "react";

const POLL_MS = 100;

/**
 * A value derived from the playhead, for panels outside the stage. The playhead lives in a
 * ref so playback never re-renders the editor; this reads it ten times a second and
 * re-renders only the caller, and only when `select` returns something new.
 */
export function usePlayheadValue<T>(
  playheadRef: RefObject<number>,
  select: (ms: number) => T,
  initial: T,
): T {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const read = () => setValue(select(playheadRef.current));
    read();
    const id = window.setInterval(read, POLL_MS);
    return () => window.clearInterval(id);
  }, [playheadRef, select]);
  return value;
}
