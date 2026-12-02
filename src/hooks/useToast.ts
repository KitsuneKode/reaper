import { useCallback, useRef } from "react";
import { toast } from "sonner";

export interface ToastAction {
  label: string;
  run: () => void;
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
  const lastRef = useRef<string | number | null>(null);

  const dismissToast = useCallback(() => {
    if (lastRef.current !== null) toast.dismiss(lastRef.current);
    lastRef.current = null;
  }, []);

  const showToast = useCallback<ShowToast>((text, opts = {}) => {
    const show = opts.error ? toast.error : toast;
    lastRef.current = show(text, {
      id: lastRef.current ?? undefined,
      duration: toastDuration(opts),
      action: opts.action ? { label: opts.action.label, onClick: opts.action.run } : undefined,
    });
  }, []);

  return { showToast, dismissToast };
}
