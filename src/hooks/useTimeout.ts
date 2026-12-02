import { useCallback, useEffect, useMemo, useRef } from "react";

export interface Timeout {
  start: (fn: () => void, ms: number) => void;
  cancel: () => boolean;
}

export function useTimeout(): Timeout {
  const idRef = useRef<number | null>(null);

  const cancel = useCallback(() => {
    if (idRef.current === null) return false;
    window.clearTimeout(idRef.current);
    idRef.current = null;
    return true;
  }, []);

  const start = useCallback(
    (fn: () => void, ms: number) => {
      cancel();
      idRef.current = window.setTimeout(() => {
        idRef.current = null;
        fn();
      }, ms);
    },
    [cancel],
  );

  useEffect(
    () => () => {
      cancel();
    },
    [cancel],
  );

  return useMemo(() => ({ start, cancel }), [start, cancel]);
}
