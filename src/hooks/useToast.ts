import { useCallback, useRef, useState } from "react";
import { useTimeout } from "./useTimeout";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastState {
  id: number;
  text: string;
  error?: boolean;
  action?: ToastAction;
}

export interface ToastOptions {
  error?: boolean;
  action?: ToastAction;
  ms?: number;
}

export type ShowToast = (text: string, opts?: ToastOptions) => void;

export function toastDuration(opts: ToastOptions): number {
  if (typeof opts.ms === "number") return opts.ms;
  if (opts.action) return 6000;
  return opts.error ? 5000 : 3200;
}

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const seqRef = useRef(0);
  const timer = useTimeout();

  const dismissToast = useCallback(() => {
    timer.cancel();
    setToast(null);
  }, [timer]);

  const showToast = useCallback<ShowToast>(
    (text, opts = {}) => {
      seqRef.current += 1;
      setToast({ id: seqRef.current, text, error: opts.error, action: opts.action });
      timer.start(() => setToast(null), toastDuration(opts));
    },
    [timer],
  );

  return { toast, showToast, dismissToast };
}
