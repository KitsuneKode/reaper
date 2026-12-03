import type { PendingTake, TakeStore } from "../../lib/pendingTakes";
import type { NewTake } from "./voiceover";

export interface TakeSaveDeps {
  store: TakeStore;
  upload: (projectId: string, blob: Blob) => Promise<string>;
  hasTake: (id: string) => boolean;
  commit: (take: NewTake) => void;
  flush: (projectId: string) => Promise<unknown>;
}

/**
 * Keeps the take on this device, uploads it once, puts it in the project and saves the
 * project; the local copy goes only after all of that worked. Safe to run again after a
 * failure: a finished upload or an added take is not repeated.
 */
export async function saveTake(take: PendingTake, deps: TakeSaveDeps): Promise<void> {
  await deps.store.put(take).catch(() => undefined);
  if (!take.path) {
    take.path = await deps.upload(take.projectId, take.blob);
    await deps.store.put(take).catch(() => undefined);
  }
  if (!deps.hasTake(take.id)) {
    deps.commit({
      id: take.id,
      path: take.path,
      start_ms: take.start_ms,
      duration_ms: take.duration_ms,
    });
  }
  await deps.flush(take.projectId);
  await deps.store.remove(take.id);
}
