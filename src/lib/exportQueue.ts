import {
  applyEvent,
  type BridgeExportEvent,
  type ExportJob,
  isActive,
  nextToStart,
  parseJobs,
  prune,
  reconcile,
  retried,
  STALE,
  update,
} from "./exportJobs";
import type { ExportOptions, ExportPreset } from "./types";

export interface ExportQueueDeps {
  start: (
    projectId: string,
    options: ExportOptions,
    revision: number | undefined,
    acceptFallbackGaps: boolean,
  ) => Promise<{ job: number }>;
  cancel: (job: number) => Promise<{ cancelled: boolean }>;
  status: () => Promise<BridgeExportEvent>;
  subscribe: (onEvent: (ev: BridgeExportEvent) => void, onOpen: () => void) => () => void;
  flush: (projectId: string) => Promise<number | undefined>;
  load: () => string | null;
  save: (raw: string) => void;
  now: () => number;
  newId: () => string;
}

export interface EnqueueRequest {
  projectId: string;
  title: string;
  preset: ExportPreset;
  options: ExportOptions;
}

type Listener = () => void;

const BUSY = /another export is still running/i;
const RECORDING = /recording is active/i;
const STALE_REVISION = /stale project revision/i;

export function errorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Export failed";
}

export class ExportQueue {
  private jobs: ExportJob[];
  private listeners = new Set<Listener>();
  private unsubscribe: (() => void) | null = null;
  private starting = false;
  private waitingForSlot = false;

  constructor(private deps: ExportQueueDeps) {
    this.jobs = parseJobs(deps.load());
    if (this.jobs.some(isActive)) this.connect();
  }

  snapshot = (): readonly ExportJob[] => this.jobs;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(next: ExportJob[]) {
    this.jobs = prune(next);
    try {
      this.deps.save(JSON.stringify(this.jobs));
    } catch {
      // storage is best effort; the queue still runs
    }
    for (const fn of this.listeners) fn();
    if (this.jobs.some(isActive)) this.connect();
    else this.disconnect();
  }

  private connect() {
    if (this.unsubscribe) return;
    this.unsubscribe = this.deps.subscribe(
      (ev) => this.onEvent(ev),
      () => void this.reconcile(),
    );
  }

  private disconnect() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private onEvent(ev: BridgeExportEvent) {
    const before = this.jobs;
    const next = applyEvent(before, ev, this.deps.now());
    if (next.some((j, i) => j !== before[i])) this.set(next);
    if (ev.active) return;
    this.waitingForSlot = false;
    void this.pump();
  }

  async reconcile() {
    if (!this.jobs.some((j) => j.status === "running") || this.starting) {
      void this.pump();
      return;
    }
    try {
      const status = await this.deps.status();
      this.set(reconcile(this.jobs, status, this.deps.now()));
    } catch {
      return;
    }
    void this.pump();
  }

  async enqueue(req: EnqueueRequest): Promise<ExportJob> {
    const revision = await this.deps.flush(req.projectId);
    const job: ExportJob = {
      id: this.deps.newId(),
      projectId: req.projectId,
      title: req.title,
      preset: req.preset,
      options: req.options,
      status: "queued",
      queuedAt: this.deps.now(),
      ...(typeof revision === "number" ? { revision } : {}),
    };
    this.set([...this.jobs, job]);
    void this.pump();
    return job;
  }

  async retry(id: string, acceptFallbackGaps = false): Promise<void> {
    const old = this.jobs.find((j) => j.id === id);
    if (!old || isActive(old)) return;
    const revision = await this.deps.flush(old.projectId);
    const job = retried(old, this.deps.newId(), this.deps.now(), acceptFallbackGaps);
    if (typeof revision === "number") job.revision = revision;
    this.set([...this.jobs.filter((j) => j.id !== id), job]);
    void this.pump();
  }

  async cancel(id: string): Promise<void> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || !isActive(job)) return;
    const now = this.deps.now();
    if (job.status === "queued") {
      this.set(update(this.jobs, id, { status: "cancelled", finishedAt: now }));
      return;
    }
    if (typeof job.bridgeJob !== "number") return;
    this.set(update(this.jobs, id, { cancelling: true }));
    try {
      const res = await this.deps.cancel(job.bridgeJob);
      if (!res.cancelled) await this.reconcile();
    } catch {
      this.set(update(this.jobs, id, { cancelling: false }));
      throw new Error("Couldn’t cancel the export. Try again.");
    }
  }

  dismissNotice(id: string) {
    const job = this.jobs.find((j) => j.id === id);
    if (job && !job.noticeDismissed) this.set(update(this.jobs, id, { noticeDismissed: true }));
  }

  remove(id: string) {
    const job = this.jobs.find((j) => j.id === id);
    if (job && !isActive(job)) this.set(this.jobs.filter((j) => j.id !== id));
  }

  async pump(): Promise<void> {
    if (this.starting || this.waitingForSlot) return;
    const job = nextToStart(this.jobs);
    if (!job) return;
    this.starting = true;
    this.set(update(this.jobs, job.id, { status: "running", stage: "starting", percent: 0 }));
    try {
      const res = await this.deps.start(
        job.projectId,
        job.options,
        job.revision,
        Boolean(job.acceptFallbackGaps),
      );
      this.set(update(this.jobs, job.id, { bridgeJob: res.job }));
    } catch (err) {
      this.set(update(this.jobs, job.id, this.startFailure(err)));
    } finally {
      this.starting = false;
    }
    if (this.jobs.some((j) => j.status === "running")) await this.reconcile();
    else void this.pump();
  }

  private startFailure(err: unknown): Partial<ExportJob> {
    const message = errorMessage(err);
    if (errorStatus(err) === 409 && BUSY.test(message)) {
      this.waitingForSlot = true;
      return { status: "queued", stage: undefined, percent: undefined };
    }
    const now = this.deps.now();
    if (errorStatus(err) === 409 && STALE_REVISION.test(message))
      return { status: "failed", error: STALE, finishedAt: now };
    if (RECORDING.test(message))
      return {
        status: "failed",
        error: "Exports can’t run while recording. Retry once the take is saved.",
        finishedAt: now,
      };
    return { status: "failed", error: message, finishedAt: now };
  }
}
