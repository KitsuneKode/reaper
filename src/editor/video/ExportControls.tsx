import { Upload } from "lucide-react";
import { useState } from "react";
import { Spinner } from "../../components/ui";
import { exportVideoRemote } from "../../lib/bridge";
import { errorText } from "../../lib/dom";
import { exportSummary } from "../../lib/files";
import type { ExportPreset, VideoProject } from "../../lib/types";
import { EXPORT_PRESETS } from "./constants";

export interface EditorNote {
  text: string;
  error?: boolean;
  revealPath?: string | null;
}

interface ExportControlsProps {
  project: VideoProject;
  onFlushSave?: (id: string) => Promise<number | undefined>;
  onNote: (note: EditorNote) => void;
  onExported?: (path: string) => void;
}

function isPreset(v: string): v is ExportPreset {
  return EXPORT_PRESETS.some((p) => p.value === v);
}

export function ExportControls({ project, onFlushSave, onNote, onExported }: ExportControlsProps) {
  const [preset, setPreset] = useState<ExportPreset>("sharp");
  const [exporting, setExporting] = useState(false);

  const runExport = async () => {
    if (project.demo_mode || !project.video_path) {
      onNote({ text: "Sample projects can’t be exported. Record a clip first." });
      return;
    }
    setExporting(true);
    try {
      const rev = onFlushSave ? await onFlushSave(project.id) : project.revision;
      const res = await exportVideoRemote(project.id, { preset, fps: project.fps }, rev);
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
      <select
        id="export-preset"
        className="select ve-preset"
        value={preset}
        disabled={exporting}
        onChange={(e) => {
          if (isPreset(e.target.value)) setPreset(e.target.value);
        }}
      >
        {EXPORT_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-primary pressable ve-cta"
        disabled={exporting}
        aria-busy={exporting}
        onClick={() => void runExport()}
      >
        {exporting ? <Spinner /> : <Upload strokeWidth={2} />}
        <span>{exporting ? "Exporting" : "Export"}</span>
      </button>
    </>
  );
}
