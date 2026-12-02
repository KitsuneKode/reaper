import { Upload } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Hint } from "../../components/hint";
import type { EditorNote } from "../../hooks/useEditorNote";
import { exportVideoRemote } from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { exportSummary } from "../../lib/files";
import type { ExportPreset, VideoProject } from "../../lib/types";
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
  const hint = social?.hint ?? EXPORT_PRESETS.find((p) => p.value === preset)?.hint ?? "";

  const runExport = async () => {
    if (project.demo_mode || !project.video_path) {
      onNote({ text: "Sample projects can’t be exported. Record a clip first." });
      return;
    }
    setExporting(true);
    try {
      const rev = onFlushSave ? await onFlushSave(project.id) : project.revision;
      const res = await exportVideoRemote(
        project.id,
        exportOptionsFor(preset, project.fps, social),
        rev,
      );
      onExported?.(res.output_path);
      onNote({ text: exportSummary(res), revealPath: res.output_path });
    } catch (err) {
      onNote({ text: errorText(err, "Export failed"), error: true });
    } finally {
      setExporting(false);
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
        <span>{exporting ? "Exporting" : "Export"}</span>
      </Button>
    </>
  );
}
