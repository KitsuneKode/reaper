import { ChevronDown, Copy, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Hint } from "../../components/hint";
import type { EditorNote } from "../../hooks/useEditorNote";
import { useExportJobs } from "../../hooks/useExportJobs";
import { copyExportedFile } from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { activeJobFor, type ExportJob, isActive, jobProgressLabel } from "../../lib/exportJobs";
import { exportQueue } from "../../lib/exportQueueInstance";
import type { ExportPreset, VideoProject } from "../../lib/types";
import { formatDuration, outputDurationMs } from "../../lib/spring";
import { effectiveWatermark } from "../../lib/watermark";
import { EXPORT_PRESETS, exportOptionsFor, type FormatPreset, isOverDuration } from "./constants";
import { FallbackConsentDialog } from "./FallbackConsentDialog";
import { exportSizeLabel } from "./formatInfo";
import { WatermarkToggle } from "./WatermarkToggle";

export type { EditorNote } from "../../hooks/useEditorNote";

interface ExportControlsProps {
  project: VideoProject;
  preset: ExportPreset;
  format: FormatPreset | null;
  onWatermarkChange: (on: boolean) => void;
  onPresetChange: (preset: ExportPreset) => void;
  onNote: (note: EditorNote) => void;
}

function isPreset(v: string): v is ExportPreset {
  return EXPORT_PRESETS.some((p) => p.value === v);
}

function buttonLabel(job: ExportJob | null): string {
  if (!job) return "Export";
  if (job.status === "queued") return "Queued";
  if (job.cancelling) return "Cancelling…";
  const pct = Math.round(job.percent ?? 0);
  if (job.stage === "audio" || job.stage === "gif" || job.stage === "finalizing")
    return jobProgressLabel(job);
  if (pct <= 0) return "Exporting";
  if (typeof job.etaMs === "number" && job.etaMs >= 1000)
    return `${pct}% · ${Math.ceil(job.etaMs / 1000)}s`;
  return `${pct}%`;
}

function latestFor(jobs: readonly ExportJob[], projectId: string): ExportJob | null {
  let latest: ExportJob | null = null;
  for (const j of jobs) {
    if (j.projectId !== projectId || isActive(j)) continue;
    if (!latest || (j.finishedAt ?? 0) > (latest.finishedAt ?? 0)) latest = j;
  }
  return latest;
}

function ExportMenu({
  project,
  preset,
  format,
  disabled,
  onWatermarkChange,
}: {
  project: VideoProject;
  preset: ExportPreset;
  format: FormatPreset | null;
  disabled: boolean;
  onWatermarkChange: (on: boolean) => void;
}) {
  const out = outputDurationMs(project.trim);
  const over = isOverDuration(format, out);
  return (
    <>
      <div className="export-menu-meta">
        <strong>{format?.hint.split(" · ")[0] ?? "Export"}</strong>
        <span className="tnum">
          {exportSizeLabel(project, preset, format)} · {formatDuration(out)}
        </span>
        {over && format && <span className="insp-warn">{format.durationNote}</span>}
      </div>
      <WatermarkToggle
        on={effectiveWatermark(project)}
        disabled={disabled}
        onChange={onWatermarkChange}
      />
    </>
  );
}

export function ExportControls({
  project,
  preset,
  format,
  onWatermarkChange,
  onPresetChange,
  onNote,
}: ExportControlsProps) {
  const jobs = useExportJobs();
  const job = activeJobFor(jobs, project.id);
  const last = latestFor(jobs, project.id);
  const exporting = job !== null;
  const consent = last?.status === "needs-consent" && !last.noticeDismissed ? last : null;
  const lastExportPath = last?.status === "done" ? (last.outputPath ?? null) : null;
  const hint = format?.hint ?? EXPORT_PRESETS.find((p) => p.value === preset)?.hint ?? "";

  const runExport = () => {
    if (project.demo_mode || !project.video_path) {
      onNote({ text: "Sample projects can’t be exported. Record a clip first." });
      return;
    }
    void exportQueue()
      .enqueue({
        projectId: project.id,
        title: project.title,
        preset,
        options: exportOptionsFor(preset, project.fps, format, effectiveWatermark(project)),
      })
      .catch((err) =>
        onNote({ text: errorText(err, "Couldn’t start the export. Try again."), error: true }),
      );
  };

  const handleCancel = () => {
    if (!job) return;
    void exportQueue()
      .cancel(job.id)
      .catch((err) =>
        onNote({ text: errorText(err, "Couldn’t cancel the export. Try again."), error: true }),
      );
  };

  const handleCopyLast = async () => {
    if (!lastExportPath) return;
    try {
      await copyExportedFile(lastExportPath);
      onNote({ text: "Copied the video. Paste it into any app." });
    } catch (err) {
      onNote({ text: errorText(err, "Couldn’t copy the file. Try again."), error: true });
    }
  };

  return (
    <>
      <label className="sr-only" htmlFor="export-preset">
        Export preset
      </label>
      <Hint label={hint} side="bottom">
        <select
          id="export-preset"
          className="select ve-preset"
          value={preset}
          disabled={exporting}
          onChange={(e) => {
            if (isPreset(e.target.value)) onPresetChange(e.target.value);
          }}
        >
          {EXPORT_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </Hint>
      {lastExportPath && !exporting && (
        <Hint label="Copy exported file to clipboard" side="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Copy exported file"
            onClick={() => void handleCopyLast()}
          >
            <Copy strokeWidth={1.75} />
          </Button>
        </Hint>
      )}
      <Button
        className="ve-cta rounded-r-none"
        disabled={exporting}
        aria-busy={exporting}
        onClick={runExport}
      >
        {exporting ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Upload data-icon="inline-start" strokeWidth={1.75} />
        )}
        <span className="tnum">{buttonLabel(job)}</span>
      </Button>
      <Popover>
        <PopoverTrigger
          render={
            <Button
              className="ml-px w-6.5 rounded-l-none"
              size="icon"
              aria-label="Export options"
            />
          }
        >
          <ChevronDown strokeWidth={1.75} />
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={8} className="w-72">
          <ExportMenu
            project={project}
            preset={preset}
            format={format}
            disabled={exporting}
            onWatermarkChange={onWatermarkChange}
          />
        </PopoverContent>
      </Popover>
      <FallbackConsentDialog
        gaps={consent?.gaps ?? null}
        onCancel={() => {
          if (consent) exportQueue().dismissNotice(consent.id);
        }}
        onConfirm={() => {
          if (!consent) return;
          void exportQueue()
            .retry(consent.id, true)
            .catch((err) =>
              onNote({
                text: errorText(err, "Couldn’t queue the export. Try again."),
                error: true,
              }),
            );
        }}
      />
      {exporting && (
        <Hint label="Cancel export" side="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cancel export"
            disabled={Boolean(job.cancelling)}
            onClick={handleCancel}
          >
            <X strokeWidth={1.75} />
          </Button>
        </Hint>
      )}
    </>
  );
}
