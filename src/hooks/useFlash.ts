import { useCallback, useState } from "react";
import { useTimeout } from "./useTimeout";

export function useFlash<T>() {
  const [value, setValue] = useState<T | null>(null);
  const timer = useTimeout();

  const show = useCallback(
    (next: T, ms: number) => {
      setValue(next);
      timer.start(() => setValue(null), ms);
    },
    [timer],
  );

  const clear = useCallback(() => {
    timer.cancel();
    setValue(null);
  }, [timer]);

  return { value, show, clear };
}

export function useDelayedFlag(delayMs: number) {
  const [on, setOn] = useState(false);
  const timer = useTimeout();
  const arm = useCallback(() => timer.start(() => setOn(true), delayMs), [timer, delayMs]);
  const clear = useCallback(() => {
    timer.cancel();
    setOn(false);
  }, [timer]);
  return { on, arm, clear };
}
