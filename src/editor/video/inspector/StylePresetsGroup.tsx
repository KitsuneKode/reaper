import { Bookmark, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { deleteStudioPreset, listStudioPresets, saveStudioPreset } from "../../../lib/bridge";
import { errorText } from "../../../lib/dom";
import type { StudioPreset } from "../../../lib/types";
import { applyLook, lookOf } from "../styleLook";
import { type InspectorContext, InspectorGroup, InspNum } from "./InspectorGroup";

const NAME_MAX = 60;

type Status = { text: string; error?: boolean } | null;

function usePresets() {
  const [presets, setPresets] = useState<StudioPreset[] | null>(null);
  useEffect(() => {
    let live = true;
    listStudioPresets()
      .then((list) => live && setPresets(list))
      .catch(() => live && setPresets([]));
    return () => {
      live = false;
    };
  }, []);
  return [presets, setPresets] as const;
}

const byName = (a: StudioPreset, b: StudioPreset) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** Save this take's look by name, and give another take a saved look in one click. */
export function StylePresetsGroup({ project, edits }: InspectorContext) {
  const [presets, setPresets] = usePresets();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const id = useId();
  if (project.demo_mode) return null;

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = draft.trim();
    if (!name) return;
    setSaving(true);
    try {
      const saved = await saveStudioPreset(name, lookOf(project));
      setPresets((cur) => [...(cur ?? []), saved].toSorted(byName));
      setDraft("");
      setStatus({ text: `Saved “${saved.name}”.` });
    } catch (err) {
      setStatus({ text: errorText(err, "Couldn’t save the preset. Try again."), error: true });
    } finally {
      setSaving(false);
    }
  };

  const apply = (preset: StudioPreset) => {
    edits.updateProject(applyLook(project, preset.look));
    setStatus({ text: `Applied “${preset.name}”. Undo puts the old look back.` });
  };

  const remove = async (preset: StudioPreset) => {
    try {
      await deleteStudioPreset(preset.id);
      setPresets((cur) => (cur ?? []).filter((p) => p.id !== preset.id));
      setStatus({ text: `Deleted “${preset.name}”.` });
    } catch (err) {
      setStatus({ text: errorText(err, "Couldn’t delete the preset. Try again."), error: true });
    }
  };

  return (
    <InspectorGroup
      title="Style presets"
      aside={presets?.length ? <InspNum>{presets.length}</InspNum> : undefined}
    >
      <p className="insp-note">
        Backdrop, frame, format, cursor, caption style, camera look and audio clean-up. Never this
        take’s cuts, captions, music or narration.
      </p>
      <form className="flex flex-col gap-1.5" onSubmit={(e) => void save(e)}>
        <label htmlFor={id} className="sfield-label">
          Save this look as
        </label>
        <div className="flex gap-1.5">
          <input
            id={id}
            value={draft}
            maxLength={NAME_MAX}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Product demo"
            autoComplete="off"
            className="h-7.5 min-w-0 flex-1 rounded-md bg-well px-2.5 text-xs text-ink-1 inset-ring inset-ring-line outline-none placeholder:text-ink-4 focus-visible:inset-ring-line-strong focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          <Button
            type="submit"
            variant="secondary"
            className="min-w-20"
            disabled={saving || !draft.trim()}
          >
            {saving ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Bookmark data-icon="inline-start" strokeWidth={1.75} />
            )}
            Save
          </Button>
        </div>
      </form>
      {presets && presets.length > 0 && (
        <ul className="insp-list" aria-label="Saved presets">
          {presets.map((p) => (
            <li key={p.id} className="flex items-center gap-1">
              <button
                type="button"
                className="insp-list-row flex-1"
                aria-label={`Apply ${p.name}`}
                onClick={() => apply(p)}
              >
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="text-ink-3">Apply</span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${p.name}`}
                onClick={() => void remove(p)}
              >
                <Trash2 strokeWidth={1.75} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p
        className={status?.error ? "insp-note text-danger-ink" : "insp-note"}
        role="status"
        hidden={!status}
      >
        {status?.text}
      </p>
    </InspectorGroup>
  );
}
