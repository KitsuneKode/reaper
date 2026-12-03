import { useSyncExternalStore } from "react";

type Listener = () => void;
let open = false;
const listeners = new Set<Listener>();

export function setJobsOpen(next: boolean) {
  open = next;
  for (const fn of listeners) fn();
}

export function openJobs() {
  setJobsOpen(true);
}

function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useJobsOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}
