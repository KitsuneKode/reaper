import type { ExportOptions, ExportPreset, FallbackGap } from "./types";

export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled" | "needs-consent";

export interface ExportJob {
  id: string;
  projectId: string;
  title: string;
  preset: ExportPreset;
  options: ExportOptions;
  revision?: number;
  acceptFallbackGaps?: boolean;
  bridgeJob?: number;
  status: JobStatus;
  stage?: string;
  percent?: number;
  etaMs?: number | null;
  outputPath?: string;
  sizeBytes?: number;
  fallback?: boolean;
  error?: string;
  gaps?: FallbackGap[];
  cancelling?: boolean;
  noticeDismissed?: boolean;
  queuedAt: number;
  finishedAt?: number;
}

export interface BridgeExportEvent {
  job?: number;
  active?: boolean;
  project_id?: string | null;
  revision?: number | null;
  preset?: string | null;
  progress?: {
    percent: number;
    eta_ms?: number | null;
    stage: string;
    frame: number;
  } | null;
  outcome?: "done" | "cancelled" | "failed" | "needs_consent" | null;
  error?: string | null;
  output_path?: string | null;
  size_bytes?: number | null;
  fallback?: boolean | null;
  fallback_gaps?: FallbackGap[] | null;
}

export const KEEP_FINISHED = 20;

export const INTERRUPTED =
  "The export stopped when the engine restarted. Retry runs it again from the start.";
export const STALE =
  "The project changed after this export was queued. Retry exports the current version.";

export function isTerminal(status: JobStatus): boolean {
  return status !== "queued" && status !== "running";
}

export function isActive(job: ExportJob): boolean {
  return !isTerminal(job.status);
}

export function activeJobFor(jobs: readonly ExportJob[], projectId: string): ExportJob | null {
  return jobs.find((j) => j.projectId === projectId && isActive(j)) ?? null;
}

export function latestExportPath(jobs: readonly ExportJob[]): string | null {
  let latest: ExportJob | null = null;
  for (const j of jobs) {
    if (j.status !== "done" || !j.outputPath) continue;
    if (!latest || (j.finishedAt ?? 0) > (latest.finishedAt ?? 0)) latest = j;
  }
  return latest?.outputPath ?? null;
}

export function nextToStart(jobs: readonly ExportJob[]): ExportJob | null {
  if (jobs.some((j) => j.status === "running")) return null;
  let first: ExportJob | null = null;
  for (const j of jobs) {
    if (j.status === "queued" && (!first || j.queuedAt < first.queuedAt)) first = j;
  }
  return first;
}

function patch(jobs: readonly ExportJob[], id: string, change: Partial<ExportJob>): ExportJob[] {
  return jobs.map((j) => (j.id === id ? { ...j, ...change } : j));
}

export function update(jobs: readonly ExportJob[], id: string, change: Partial<ExportJob>) {
  return patch(jobs, id, change);
}

function finished(job: ExportJob, ev: BridgeExportEvent, now: number): Partial<ExportJob> {
  const base = { finishedAt: now, cancelling: false, etaMs: null };
  switch (ev.outcome) {
    case "done":
      return {
        ...base,
        status: "done",
        percent: 100,
        stage: "done",
        outputPath: ev.output_path ?? undefined,
        sizeBytes: ev.size_bytes ?? undefined,
        fallback: Boolean(ev.fallback),
      };
    case "cancelled":
      return { ...base, status: "cancelled" };
    case "needs_consent":
      return {
        ...base,
        status: "needs-consent",
        gaps: ev.fallback_gaps ?? [],
        error: ev.error ?? undefined,
      };
    case "failed":
      return { ...base, status: "failed", error: ev.error || "Export failed" };
    default:
      return job.status === "running" ? { ...base, status: "failed", error: INTERRUPTED } : {};
  }
}

export function applyEvent(
  jobs: readonly ExportJob[],
  ev: BridgeExportEvent,
  now = Date.now(),
): ExportJob[] {
  if (typeof ev.job !== "number") return [...jobs];
  const job = jobs.find((j) => j.status === "running" && j.bridgeJob === ev.job);
  if (!job) return [...jobs];
  if (ev.active) {
    const p = ev.progress;
    if (!p) return [...jobs];
    return patch(jobs, job.id, {
      stage: p.stage,
      percent: Math.max(job.percent ?? 0, Math.min(100, p.percent)),
      etaMs: p.eta_ms ?? null,
    });
  }
  return patch(jobs, job.id, finished(job, ev, now));
}

export function reconcile(
  jobs: readonly ExportJob[],
  status: BridgeExportEvent,
  now = Date.now(),
): ExportJob[] {
  return jobs.map((j) => {
    if (j.status !== "running") return j;
    if (typeof j.bridgeJob !== "number") {
      return { ...j, status: "failed", error: INTERRUPTED, finishedAt: now, cancelling: false };
    }
    if (status.job === j.bridgeJob && status.project_id === j.projectId) {
      return applyEvent([j], status, now)[0] ?? j;
    }
    return { ...j, status: "failed", error: INTERRUPTED, finishedAt: now, cancelling: false };
  });
}

export function retried(job: ExportJob, id: string, now: number, accept = false): ExportJob {
  return {
    id,
    projectId: job.projectId,
    title: job.title,
    preset: job.preset,
    options: job.options,
    status: "queued",
    queuedAt: now,
    ...(accept ? { acceptFallbackGaps: true } : {}),
  };
}

export function prune(jobs: readonly ExportJob[]): ExportJob[] {
  const finishedIds = new Set(
    jobs
      .filter((j) => isTerminal(j.status))
      .toSorted((a, b) => (b.finishedAt ?? b.queuedAt) - (a.finishedAt ?? a.queuedAt))
      .slice(0, KEEP_FINISHED)
      .map((j) => j.id),
  );
  return jobs.filter((j) => isActive(j) || finishedIds.has(j.id));
}

function isJob(v: unknown): v is ExportJob {
  if (!v || typeof v !== "object") return false;
  const j = v as Partial<ExportJob>;
  return (
    typeof j.id === "string" &&
    typeof j.projectId === "string" &&
    typeof j.status === "string" &&
    typeof j.queuedAt === "number" &&
    typeof j.options === "object"
  );
}

export function parseJobs(raw: string | null): ExportJob[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? prune(parsed.filter(isJob)) : [];
  } catch {
    return [];
  }
}

export function sortForView(jobs: readonly ExportJob[]): ExportJob[] {
  const rank = (j: ExportJob) => (j.status === "running" ? 0 : j.status === "queued" ? 1 : 2);
  return jobs.toSorted((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (a.status === "queued") return a.queuedAt - b.queuedAt;
    return (b.finishedAt ?? b.queuedAt) - (a.finishedAt ?? a.queuedAt);
  });
}

export function jobProgressLabel(job: ExportJob): string {
  switch (job.status) {
    case "queued":
      return "Waiting for the export before it";
    case "done":
      return "Saved";
    case "cancelled":
      return "Cancelled";
    case "needs-consent":
      return "Needs your OK to export without the GPU";
    case "failed":
      return job.error || "Export failed";
    case "running":
      break;
  }
  if (job.cancelling) return "Cancelling…";
  if (job.stage === "audio") return "Mixing audio…";
  if (job.stage === "gif") return "Making the GIF…";
  if (job.stage === "finalizing") return "Saving…";
  const pct = Math.round(job.percent ?? 0);
  if (pct <= 0) return "Starting…";
  if (typeof job.etaMs === "number" && job.etaMs >= 1000)
    return `${pct}% · ${Math.ceil(job.etaMs / 1000)} s left`;
  return `${pct}%`;
}
