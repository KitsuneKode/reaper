import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { SegmentedControl } from "../../../components/fields";
import { Hint } from "../../../components/hint";
import { formatTimecode } from "../../../lib/spring";
import type { RedactStyle, VideoAnnotation, VideoProject } from "../../../lib/types";
import type { OutputGeometry } from "../../composite";
import { REDACT_OPTIONS } from "../../screenshot/constants";
import { rulerLabel } from "../timeline";
import { markCutAway, placementAt, rectOf, visibleRect } from "../redactionPlacement";
import { type InspectorContext, InspectorGroup, InspNum } from "./InspectorGroup";

const styleOf = (m: VideoAnnotation): RedactStyle => m.redact_style ?? "pixelate";
const labelOf = (m: VideoAnnotation) =>
  REDACT_OPTIONS.find((o) => o.value === styleOf(m))?.label ?? "Pixelate";

/** Whether the reframe crop leaves the box outside the frame for its whole span's middle. */
function offFrame(project: VideoProject, geo: OutputGeometry, m: VideoAnnotation): boolean {
  const mid = (m.start_ms + m.end_ms) / 2;
  const [vx0, vy0, vx1, vy1] = visibleRect(placementAt({ ...project, zooms: [] }, mid, geo), geo);
  const [x0, y0, x1, y1] = rectOf(m);
  return x1 <= vx0 || x0 >= vx1 || y1 <= vy0 || y0 >= vy1;
}

function SelectedRegion({ ctx, mark }: { ctx: InspectorContext; mark: VideoAnnotation }) {
  const { project, view, marks, player, format } = ctx;
  const cut = markCutAway(project.trim, mark.start_ms, mark.end_ms);
  const notes = [
    cut && "Cut from the export.",
    !cut && offFrame(project, view.geo, mark) && `Off frame in ${format?.label ?? "this format"}.`,
    project.cursor_baked_in && "The cursor is part of this recording, so the box hides it too.",
    player.playing && "Pause to draw.",
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-2.5">
      <div className="flex items-center justify-between">
        <span className="sfield-label">Selected region</span>
        <InspNum>
          {formatTimecode(mark.start_ms)} – {formatTimecode(mark.end_ms)}
        </InspNum>
      </div>
      <SegmentedControl<RedactStyle>
        label="How to hide it"
        full
        value={styleOf(mark)}
        onChange={marks.setMarkStyle}
        options={REDACT_OPTIONS}
      />
      <div className="flex gap-1.5">
        <Button variant="secondary" className="flex-1" onClick={() => marks.setMarkEdge("start")}>
          Start here
        </Button>
        <Button variant="secondary" className="flex-1" onClick={() => marks.setMarkEdge("end")}>
          End here
        </Button>
        <Hint label="Show it again" keys={["Del"]}>
          <Button
            variant="destructive"
            size="icon"
            aria-label="Delete hidden region"
            onClick={marks.deleteSelectedMark}
          >
            <Trash2 strokeWidth={1.75} />
          </Button>
        </Hint>
      </div>
      {notes.map((n) => (
        <p key={String(n)} className="insp-note">
          {n}
        </p>
      ))}
    </div>
  );
}

/**
 * Hidden regions (docs/ANNOTATIONS.md): boxes pixelated, blurred or blacked out in the
 * preview and every export. The list selects one; the selected one's style and timing.
 */
export function HiddenRegionsGroup(ctx: InspectorContext) {
  const { project, marks, selection } = ctx;
  const regions = (project.annotations ?? []).filter((m) => m.kind === "blur");
  const selected = selection.selectedMark;
  return (
    <InspectorGroup
      title="Hidden regions"
      aside={
        <Hint label="Hide a region at the playhead" keys={["H"]}>
          <Button variant="ghost" size="sm" onClick={marks.addMarkAtPlayhead}>
            <Plus data-icon="inline-start" strokeWidth={1.75} />
            Add
          </Button>
        </Hint>
      }
    >
      {regions.length > 0 ? (
        <ul className="insp-list">
          {regions.map((m, i) => (
            <li key={m.id}>
              <button
                type="button"
                className="insp-list-row"
                aria-pressed={m.id === selected?.id}
                onClick={() => marks.selectMark(m.id === selected?.id ? null : m.id)}
              >
                <span className="min-w-0 flex-1 truncate">
                  Region {i + 1}
                  <span className="ink-3"> · {labelOf(m)}</span>
                </span>
                <InspNum>{rulerLabel(m.start_ms)}</InspNum>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="insp-note">
          Nothing hidden. Press <Kbd>H</Kbd> at the playhead to cover a password, a name or a
          notification.
        </p>
      )}
      {selected?.kind === "blur" && <SelectedRegion ctx={ctx} mark={selected} />}
    </InspectorGroup>
  );
}
