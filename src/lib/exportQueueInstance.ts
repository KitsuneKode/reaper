import {
  cancelVideoExport,
  fetchExportStatus,
  startVideoExport,
  subscribeExportEvents,
} from "./bridge";
import { ExportQueue } from "./exportQueue";

const STORE_KEY = "reaper:export-jobs";

let flushSave: (projectId: string) => Promise<number | undefined> = async () => undefined;

export function setExportFlush(fn: (projectId: string) => Promise<number | undefined>) {
  flushSave = fn;
}

function load(): string | null {
  try {
    return window.localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

function save(raw: string) {
  try {
    window.localStorage.setItem(STORE_KEY, raw);
  } catch {
    // private windows refuse storage; jobs still run for this session
  }
}

let instance: ExportQueue | null = null;

export function exportQueue(): ExportQueue {
  instance ??= new ExportQueue({
    start: startVideoExport,
    cancel: cancelVideoExport,
    status: fetchExportStatus,
    subscribe: subscribeExportEvents,
    flush: (id) => flushSave(id),
    load,
    save,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });
  return instance;
}
