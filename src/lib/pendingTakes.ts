/** A recorded take kept on this device until both its upload and the project save succeed. */
export interface PendingTake {
  id: string;
  projectId: string;
  blob: Blob;
  start_ms: number;
  duration_ms: number;
  created: number;
  path?: string;
}

export interface TakeStore {
  put: (take: PendingTake) => Promise<void>;
  list: (projectId: string) => Promise<PendingTake[]>;
  remove: (id: string) => Promise<void>;
}

const DB = "reaper-pending-takes";
const STORE = "takes";

export function memoryTakeStore(): TakeStore {
  const takes = new Map<string, PendingTake>();
  return {
    put: async (take) => {
      takes.set(take.id, take);
    },
    list: async (projectId) =>
      [...takes.values()]
        .filter((t) => t.projectId === projectId)
        .toSorted((a, b) => a.created - b.created),
    remove: async (id) => {
      takes.delete(id);
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.addEventListener("success", () => resolve(req.result), { once: true });
    req.addEventListener("error", () => reject(req.error ?? new Error("IndexedDB failed")), {
      once: true,
    });
  });
}

function openDb(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB, 1);
  req.addEventListener("upgradeneeded", () => {
    const store = req.result.createObjectStore(STORE, { keyPath: "id" });
    store.createIndex("projectId", "projectId");
  });
  return request(req);
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, mode);
    const result = await request(run(tx.objectStore(STORE)));
    await new Promise<void>((resolve, reject) => {
      if (mode === "readonly") return resolve();
      tx.addEventListener("complete", () => resolve(), { once: true });
      tx.addEventListener("error", () => reject(tx.error ?? new Error("IndexedDB failed")), {
        once: true,
      });
      tx.addEventListener("abort", () => reject(tx.error ?? new Error("IndexedDB aborted")), {
        once: true,
      });
    });
    return result;
  } finally {
    db.close();
  }
}

/** IndexedDB when the browser has it, otherwise memory (the take then lives as long as the tab). */
export function browserTakeStore(): TakeStore {
  if (typeof indexedDB === "undefined") return memoryTakeStore();
  const fallback = memoryTakeStore();
  return {
    put: (take) =>
      withStore("readwrite", (s) => s.put(take)).then(
        () => undefined,
        () => fallback.put(take),
      ),
    list: async (projectId) => {
      const [kept, mem] = await Promise.all([
        withStore("readonly", (s) =>
          s.index("projectId").getAll(IDBKeyRange.only(projectId)),
        ).catch(() => [] as PendingTake[]),
        fallback.list(projectId),
      ]);
      return [...kept, ...mem].toSorted((a, b) => a.created - b.created);
    },
    remove: async (id) => {
      await fallback.remove(id);
      await withStore("readwrite", (s) => s.delete(id)).catch(() => undefined);
    },
  };
}
