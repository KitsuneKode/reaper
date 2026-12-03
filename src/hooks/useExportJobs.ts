import { useSyncExternalStore } from "react";
import type { ExportJob } from "../lib/exportJobs";
import { exportQueue } from "../lib/exportQueueInstance";

export function useExportJobs(): readonly ExportJob[] {
  const queue = exportQueue();
  return useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
}
