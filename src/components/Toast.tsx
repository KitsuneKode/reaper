import { AlertCircle, Check } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import type { ToastState } from "../hooks/useToast";

export function ToastViewport({ toast }: { toast: ToastState | null }) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-4"
      aria-live="polite"
      role="status"
    >
      <AnimatePresence initial={false} mode="popLayout">
        {toast && (
          <m.div
            key={toast.id}
            className={`toast pointer-events-auto ${toast.error ? "is-error" : ""}`}
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 520, damping: 38 }}
          >
            {toast.error ? (
              <AlertCircle className="toast-icon" strokeWidth={2} />
            ) : (
              <Check className="toast-icon" strokeWidth={2} />
            )}
            <span className="min-w-0 flex-1 truncate" title={toast.text}>
              {toast.text}
            </span>
            {toast.action ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm pressable"
                onClick={toast.action.run}
              >
                {toast.action.label}
              </button>
            ) : (
              <span className="w-1.5" />
            )}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
