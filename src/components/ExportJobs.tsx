import { Copy, FolderOpen, ListVideo, RotateCcw, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useExportJobs } from "../hooks/useExportJobs";
import { copyExportedFile, revealInFiles } from "../lib/bridge";
import { errorText, isPlainSentence } from "../lib/dom";
import { type ExportJob, isActive, jobProgressLabel, sortForView } from "../lib/exportJobs";
import type { ExportPreset } from "../lib/types";
import { EXPORT_PRESETS } from "../editor/video/constants";
import { exportQueue } from "../lib/exportQueueInstance";
import { openJobs, setJobsOpen, useJobsOpen } from "../lib/jobsPanel";
import { exportSummary } from "../lib/files";
import { Hint } from "./hint";

const presetLabel = (preset: ExportPreset) =>
  EXPORT_PRESETS.find((p) => p.value === preset)?.label ?? preset;

const quoted = (job: ExportJob) => `“${job.title || "Untitled"}”`;

function reportError(err: unknown, fallback: string) {
  toast.error(errorText(err, fallback));
}

function reveal(path: string) {
  void revealInFiles(path).catch((err) => reportError(err, "Couldn’t open the folder. Try again."));
}

function copyFile(path: string) {
  void copyExportedFile(path)
    .then(() => toast("Copied the video. Paste it into any app."))
    .catch((err) => reportError(err, "Couldn’t copy the file. Try again."));
}

function cancel(job: ExportJob) {
  void exportQueue()
    .cancel(job.id)
    .catch((err) => reportError(err, "Couldn’t cancel the export. Try again."));
}

function retry(job: ExportJob, acceptFallbackGaps = false) {
  void exportQueue()
    .retry(job.id, acceptFallbackGaps)
    .catch((err) => reportError(err, "Couldn’t queue the export. Try again."));
}

function JobActions({ job }: { job: ExportJob }) {
  if (isActive(job)) {
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={job.cancelling}
        onClick={() => cancel(job)}
        aria-label={`Cancel the export of ${quoted(job)}`}
      >
        <X data-icon="inline-start" strokeWidth={1.75} />
        Cancel
      </Button>
    );
  }
  if (job.status === "done" && job.outputPath) {
    const path = job.outputPath;
    return (
      <>
        <Button variant="ghost" size="sm" onClick={() => reveal(path)}>
          <FolderOpen data-icon="inline-start" strokeWidth={1.75} />
          Show in Files
        </Button>
        <Button variant="ghost" size="sm" onClick={() => copyFile(path)}>
          <Copy data-icon="inline-start" strokeWidth={1.75} />
          Copy file
        </Button>
      </>
    );
  }
  if (job.status === "needs-consent") {
    return (
      <Button variant="outline" size="sm" onClick={() => retry(job, true)}>
        Export without them
      </Button>
    );
  }
  return (
    <Button variant="ghost" size="sm" onClick={() => retry(job)}>
      <RotateCcw data-icon="inline-start" strokeWidth={1.75} />
      Retry
    </Button>
  );
}

function JobRow({ job }: { job: ExportJob }) {
  const running = job.status === "running";
  const pct = Math.round(job.percent ?? 0);
  return (
    <li className="job-row" data-status={job.status}>
      <div className="job-head">
        <span className="job-title">{job.title || "Untitled"}</span>
        <span className="job-preset">{presetLabel(job.preset)}</span>
      </div>
      <p className="job-state tnum" aria-live={running ? "polite" : undefined}>
        {jobProgressLabel(job)}
      </p>
      {job.status === "needs-consent" && job.gaps?.length ? (
        <ul className="fallback-gaps job-gaps">
          {job.gaps.map((gap) => (
            <li key={gap.id}>{gap.label}</li>
          ))}
        </ul>
      ) : null}
      {running && (
        <div
          className="job-bar"
          role="progressbar"
          aria-label={`Export of ${quoted(job)}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <span style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
      )}
      <div className="job-actions">
        <JobActions job={job} />
      </div>
    </li>
  );
}

export function JobsButton() {
  const jobs = useExportJobs();
  const open = useJobsOpen();
  const running = jobs.some((j) => j.status === "running");
  const queued = jobs.filter((j) => j.status === "queued").length;
  const label = running ? `Exports, one running${queued ? `, ${queued} waiting` : ""}` : "Exports";
  return (
    <Popover open={open} onOpenChange={setJobsOpen}>
      <Hint label="Exports" side="bottom">
        <PopoverTrigger
          render={<Button variant="ghost" size="icon" aria-label={label} data-busy={running} />}
        >
          {running ? <Spinner /> : <ListVideo strokeWidth={1.75} />}
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="end" sideOffset={8} className="w-88">
        <div className="jobs-panel">
          <h2 className="jobs-title">Exports</h2>
          {jobs.length === 0 ? (
            <p className="jobs-empty">
              Nothing exported yet. Exports keep running here when you leave the editor.
            </p>
          ) : (
            <ul className="jobs-list">
              {sortForView(jobs).map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const quietDismiss = new Set<string>();

function onToastDismissed(id: string) {
  if (quietDismiss.delete(id)) return;
  exportQueue().dismissNotice(id);
}

function signature(job: ExportJob): string {
  const step = job.status === "running" ? Math.floor((job.percent ?? 0) / 5) : 0;
  return `${job.status}:${step}:${job.stage ?? ""}:${job.cancelling ? 1 : 0}`;
}

function showJobToast(job: ExportJob, onDismiss: () => void) {
  const base = { id: job.id, onDismiss };
  const what = quoted(job);
  switch (job.status) {
    case "queued":
      toast(`Queued ${what}`, {
        ...base,
        description: "It starts when the export before it finishes.",
        duration: 4000,
      });
      return;
    case "running":
      toast.loading(`Exporting ${what}`, {
        ...base,
        description: jobProgressLabel(job),
        duration: Number.POSITIVE_INFINITY,
        action: job.cancelling ? undefined : { label: "Cancel", onClick: () => cancel(job) },
      });
      return;
    case "done": {
      const path = job.outputPath;
      toast.success(`Exported ${what}`, {
        ...base,
        description: path
          ? exportSummary({ output_path: path, size_bytes: job.sizeBytes ?? 0 }) +
            (job.fallback ? " · made without the GPU" : "")
          : undefined,
        duration: 8000,
        action: path ? { label: "Show in Files", onClick: () => reveal(path) } : undefined,
      });
      return;
    }
    case "failed":
      toast.error(`Couldn’t export ${what}`, {
        ...base,
        description:
          job.error && isPlainSentence(job.error) ? job.error : "Press Retry to try again.",
        duration: 12000,
        action: { label: "Retry", onClick: () => retry(job) },
      });
      return;
    case "needs-consent":
      toast.warning(`${what} needs the GPU`, {
        ...base,
        description: "Without it, some effects are left out. Review them before exporting.",
        duration: Number.POSITIVE_INFINITY,
        action: { label: "Review", onClick: openJobs },
      });
      return;
    case "cancelled":
      toast(`Cancelled ${what}`, { ...base, duration: 3000 });
      return;
  }
}

export function ExportJobToasts({ openProjectId }: { openProjectId: string | null }) {
  const jobs = useExportJobs();
  const panelShown = useJobsOpen();
  const seen = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Map(jobs.filter((j) => !isActive(j)).map((j) => [j.id, signature(j)]));
    }
    const shown = seen.current;
    if (panelShown) {
      const visible = new Set(
        toast
          .getToasts()
          .filter((t) => !("dismiss" in t && t.dismiss))
          .map((t) => t.id),
      );
      for (const job of jobs) {
        if (!visible.has(job.id)) continue;
        quietDismiss.add(job.id);
        toast.dismiss(job.id);
      }
    }
    for (const job of jobs) {
      const sig = signature(job);
      if (shown.get(job.id) === sig) continue;
      shown.set(job.id, sig);
      if (job.noticeDismissed) continue;
      if (job.status === "needs-consent" && job.projectId === openProjectId) {
        quietDismiss.add(job.id);
        toast.dismiss(job.id);
        continue;
      }
      if (panelShown) continue;
      showJobToast(job, () => onToastDismissed(job.id));
    }
  }, [jobs, openProjectId, panelShown]);

  return null;
}
