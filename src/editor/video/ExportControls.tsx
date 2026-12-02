import { Copy, Upload, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Hint } from "../../components/hint";
import type { EditorNote } from "../../hooks/useEditorNote";
import {
  cancelVideoExport,
  copyExportedFile,
  exportVideoRemote,
  subscribeExportProgress,
} from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { exportSummary } from "../../lib/files";
import type { ExportPreset, ExportProgress, VideoProject } from "../../lib/types";
import { EXPORT_PRESETS, exportOptionsFor, type SocialPreset } from "./constants";

export type { EditorNote } from "../../hooks/useEditorNote";

interface ExportControlsProps {
  project: VideoProject;
  preset: ExportPreset;
  social: SocialPreset | null;
  onPresetChange: (preset: ExportPreset) => void;
  onFlushSave?: (id: string) => Promise<number | undefined>;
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

async function handleCancel() {
  try {
    await cancelVideoExport();
  } catch {
    // ignore if already finished
  }
}

export function ExportControls({
  project,
  preset,
  social,
  onPresetChange,
  onFlushSave,
  onNote,
  onExported,
}: ExportControlsProps) {
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [lastExportPath, setLastExportPath] = useState<string | null>(null);
  const hint = social?.hint ?? EXPORT_PRESETS.find((p) => p.value === preset)?.hint ?? "";

  const runExport = async () => {
    if (project.demo_mode || !project.video_path) {
      onNote({ text: "Sample projects can’t be exported. Record a clip first." });
      return;
    }
    setExporting(true);
    setProgress(null);
    const unsub = subscribeExportProgress(project.id, setProgress);
    try {
      const rev = onFlushSave ? await onFlushSave(project.id) : project.revision;
      const res = await exportVideoRemote(
        project.id,
        exportOptionsFor(preset, project.fps, social),
        rev,
      );
      setLastExportPath(res.output_path);
      onExported?.(res.output_path);
      onNote({ text: exportSummary(res), revealPath: res.output_path });
    } catch (err) {
      const msg = errorText(err, "Export failed");
      onNote({ text: msg, error: msg !== "Export cancelled" });
    } finally {
      unsub();
      setExporting(false);
      setProgress(null);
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
        className="ve-cta"
        disabled={exporting}
        aria-busy={exporting}
        onClick={() => void runExport()}
      >
        {exporting ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Upload data-icon="inline-start" strokeWidth={2} />
        )}
        <span className="tnum">{exporting ? progressLabel(progress) : "Export"}</span>
      </Button>
      {exporting && (
        <Hint label="Cancel export" side="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cancel export"
            onClick={() => void handleCancel()}
          >
            <X strokeWidth={2} />
          </Button>
        </Hint>
      )}
    </>
  );
}
