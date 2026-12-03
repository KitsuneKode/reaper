import { ChevronDown, Copy, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Hint } from "../../components/hint";
import type { EditorNote } from "../../hooks/useEditorNote";
import {
  BridgeHttpError,
  cancelVideoExport,
  copyExportedFile,
  exportVideoRemote,
  subscribeExportProgress,
} from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { exportSummary } from "../../lib/files";
import type { ExportPreset, ExportProgress, FallbackGap, VideoProject } from "../../lib/types";
import type { FlushSave } from "../../lib/saveQueue";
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
  onFlushSave?: FlushSave;
  onNote: (note: EditorNote) => void;
  onExported?: (path: string) => void;
}

function isPreset(v: string): v is ExportPreset {
  return EXPORT_PRESETS.some((p) => p.value === v);
}

function progressLabel(p: ExportProgress | null): string {
  if (!p) return "Exporting";
  if (p.stage === "audio") return "Audio…";
  if (p.stage === "gif") return "GIF…";
  if (p.stage === "finalizing") return "Saving…";
  const pct = Math.round(p.percent);
  if (typeof p.eta_ms === "number" && p.eta_ms >= 1000 && p.frame > 0) {
    const secs = Math.ceil(p.eta_ms / 1000);
    return `${pct}% · ${secs}s`;
  }
  return pct > 0 ? `${pct}%` : "Exporting";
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
  onFlushSave,
  onNote,
  onExported,
}: ExportControlsProps) {
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [lastExportPath, setLastExportPath] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [fallbackGaps, setFallbackGaps] = useState<FallbackGap[] | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      unsubRef.current?.();
      unsubRef.current = null;
    };
  }, []);
  const hint = format?.hint ?? EXPORT_PRESETS.find((p) => p.value === preset)?.hint ?? "";

  const runExport = async (acceptFallbackGaps = false) => {
    if (project.demo_mode || !project.video_path) {
      onNote({ text: "Sample projects can’t be exported. Record a clip first." });
      return;
    }
    setExporting(true);
    setCancelling(false);
    setProgress(null);
    unsubRef.current?.();
    unsubRef.current = subscribeExportProgress(project.id, (p) => {
      if (mountedRef.current) setProgress(p);
    });
    try {
      const rev = onFlushSave ? await onFlushSave(project.id) : project.revision;
      const res = await exportVideoRemote(
        project.id,
        exportOptionsFor(preset, project.fps, format, effectiveWatermark(project)),
        rev,
        acceptFallbackGaps,
      );
      if (mountedRef.current) setLastExportPath(res.output_path);
      onExported?.(res.output_path);
      const summary = exportSummary(res);
      onNote({
        text: res.fallback ? `${summary} · made without the GPU` : summary,
        revealPath: res.output_path,
      });
    } catch (err) {
      if (err instanceof BridgeHttpError && err.fallbackGaps?.length) {
        if (mountedRef.current) setFallbackGaps(err.fallbackGaps);
        return;
      }
      const msg = errorText(err, "Export failed");
      onNote({ text: msg, error: msg !== "Export cancelled" });
    } finally {
      unsubRef.current?.();
      unsubRef.current = null;
      if (mountedRef.current) {
        setExporting(false);
        setCancelling(false);
        setProgress(null);
      }
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const res = await cancelVideoExport();
      if (!res.cancelled && mountedRef.current) setCancelling(false);
    } catch (err) {
      if (mountedRef.current) setCancelling(false);
      onNote({ text: errorText(err, "Couldn’t cancel the export"), error: true });
    }
  };

  const handleCopyLast = async () => {
    if (!lastExportPath) return;
    try {
      await copyExportedFile(lastExportPath);
      onNote({ text: "Copied exported file to clipboard" });
    } catch (err) {
      onNote({ text: errorText(err, "Couldn’t copy file"), error: true });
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
        onClick={() => void runExport()}
      >
        {exporting ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Upload data-icon="inline-start" strokeWidth={2} />
        )}
        <span className="tnum">
          {exporting ? (cancelling ? "Cancelling…" : progressLabel(progress)) : "Export"}
        </span>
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
          <ChevronDown strokeWidth={2} />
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
        gaps={fallbackGaps}
        onCancel={() => setFallbackGaps(null)}
        onConfirm={() => {
          setFallbackGaps(null);
          void runExport(true);
        }}
      />
      {exporting && (
        <Hint label="Cancel export" side="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cancel export"
            disabled={cancelling}
            onClick={() => void handleCancel()}
          >
            <X strokeWidth={2} />
          </Button>
        </Hint>
      )}
    </>
  );
}
