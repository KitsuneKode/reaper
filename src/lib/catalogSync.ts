import type { ReaperProject } from "./types";

export interface MergeCatalogOptions {
  isDirty: (id: string) => boolean;
  isSample: (p: ReaperProject) => boolean;
  hiddenIds?: ReadonlySet<string>;
}

export function mergeCatalog(
  prev: ReaperProject[],
  disk: ReaperProject[],
  opts: MergeCatalogOptions,
): ReaperProject[] {
  const hidden = opts.hiddenIds ?? new Set<string>();
  const prevById = new Map(prev.map((p) => [p.id, p]));
  const diskIds = new Set(disk.map((p) => p.id));
  const out: ReaperProject[] = [];
  for (const p of disk) {
    if (hidden.has(p.id)) continue;
    const old = prevById.get(p.id);
    if (old && opts.isDirty(p.id)) {
      out.push(old);
      continue;
    }
    if (p.kind === "video" && old?.kind === "video" && old.telemetry && !p.telemetry) {
      out.push({ ...p, telemetry: old.telemetry });
      continue;
    }
    out.push(p);
  }
  for (const p of prev) {
    if (diskIds.has(p.id) || hidden.has(p.id)) continue;
    if (opts.isDirty(p.id) || opts.isSample(p)) out.push(p);
  }
  return out;
}

export interface StudioSyncSnapshot {
  seq: number;
  open_seq: number;
  open_project: string | null;
}

export interface StudioSyncDeps {
  fetchSync: () => Promise<StudioSyncSnapshot | null>;
  refresh: (openProjectId: string | null) => Promise<void>;
  onError?: (err: unknown) => void;
  onRecovered?: () => void;
}

export interface StudioSyncController {
  start: (initialProjectId: string | null) => Promise<void>;
  poll: () => Promise<void>;
  acknowledged: () => { seq: number | null; open_seq: number | null };
}

export function createStudioSync(deps: StudioSyncDeps): StudioSyncController {
  let seq: number | null = null;
  let openSeq: number | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let failing = false;

  const succeed = (snap: StudioSyncSnapshot | null) => {
    if (snap) {
      seq = snap.seq;
      openSeq = snap.open_seq;
    }
    if (failing) {
      failing = false;
      deps.onRecovered?.();
    }
  };

  const fail = (err: unknown) => {
    failing = true;
    deps.onError?.(err);
  };

  const once = async (initialProjectId?: string | null) => {
    const snap = await deps.fetchSync();
    if (initialProjectId !== undefined) {
      try {
        await deps.refresh(initialProjectId);
        succeed(snap);
      } catch (err) {
        if (snap) fail(err);
      }
      return;
    }
    if (!snap) return;
    const seqChanged = seq === null || snap.seq !== seq;
    const openChanged = openSeq !== null && snap.open_seq !== openSeq;
    if (!seqChanged && !openChanged) return;
    try {
      await deps.refresh(openChanged ? snap.open_project : null);
      succeed(snap);
    } catch (err) {
      fail(err);
    }
  };

  const serial = (fn: () => Promise<void>): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        await fn();
        while (again) {
          again = false;
          await once();
        }
      } finally {
        running = null;
      }
    })();
    return running;
  };

  return {
    start: (initialProjectId) => serial(() => once(initialProjectId)),
    poll: () => serial(() => once()),
    acknowledged: () => ({ seq, open_seq: openSeq }),
  };
}
