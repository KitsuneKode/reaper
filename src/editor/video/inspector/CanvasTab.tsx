import { Monitor, RotateCcw, Wand2 } from "lucide-react";
import { Segmented, SliderField, Spinner, SwitchRow } from "../../../components/ui";
import { fileName } from "../../../lib/files";
import { BACKDROP_PRESETS, backdropCss, backdropOf } from "../../../lib/presets";
import { formatDuration, formatTimecode } from "../../../lib/spring";
import { SPEEDS } from "../constants";
import { resetTrim } from "../projectEdits";
import { isTrimDirty, rulerLabel, silenceSummary, trimmedDurationMs } from "../timeline";
import { type InspectorContext, InspectorGroup, InspNum } from "./InspectorGroup";

function ClipGroup({ project, frames }: InspectorContext) {
  const clipName = project.demo_mode ? "Sample take" : fileName(project.video_path) || "Recording";
  const thumb = frames[Math.floor(frames.length / 3)] ?? frames[0];
  return (
    <InspectorGroup
      title="Clip"
      aside={<InspNum>{formatDuration(trimmedDurationMs(project.trim))} out</InspNum>}
    >
      <div className="insp-clip">
        <span className="insp-clip-thumb">
          {thumb && <img src={thumb} alt="" draggable={false} />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[12.5px] ink-1" title={clipName}>
            {clipName}
          </span>
          <InspNum>
            {project.width}×{project.height} · {project.fps} fps ·{" "}
            {formatDuration(project.duration_ms)}
          </InspNum>
        </span>
      </div>
    </InspectorGroup>
  );
}

function BackdropGroup({ project, edits }: InspectorContext) {
  const { backdrop } = project;
  const label = BACKDROP_PRESETS.find((b) => b.preset_id === backdrop.preset_id)?.label ?? "Custom";
  return (
    <InspectorGroup title="Backdrop" aside={<span className="insp-meta">{label}</span>}>
      <div className="insp-swatches" role="radiogroup" aria-label="Backdrop">
        {BACKDROP_PRESETS.map((b) => (
          <button
            key={b.preset_id}
            type="button"
            role="radio"
            aria-checked={backdrop.preset_id === b.preset_id}
            aria-label={b.label}
            title={b.label}
            className="swatch"
            style={{ background: backdropCss(b) }}
            onClick={() => edits.updateProject({ backdrop: backdropOf(b, backdrop.halftone) })}
          />
        ))}
      </div>
      <SwitchRow
        label="Halftone texture"
        checked={Boolean(backdrop.halftone)}
        onChange={(v) => edits.updateProject({ backdrop: { ...backdrop, halftone: v } })}
      />
    </InspectorGroup>
  );
}

function FrameGroup({ project, view, edits }: InspectorContext) {
  const fitPct = Math.round((view.geo.frameW / view.geo.outW) * 100);
  return (
    <InspectorGroup title="Frame" aside={<InspNum>{fitPct}% fit</InspNum>}>
      <SliderField
        label="Padding"
        min={0}
        max={180}
        step={2}
        value={project.frame.padding}
        onChange={(v) => edits.updateFrame({ padding: v })}
        format={(v) => `${v}px`}
      />
      <SliderField
        label="Corners"
        min={0}
        max={48}
        value={project.frame.radius}
        onChange={(v) => edits.updateFrame({ radius: v })}
        format={(v) => `${v}px`}
      />
      <SliderField
        label="Shadow"
        min={0}
        max={1}
        step={0.01}
        value={project.frame.shadow}
        onChange={(v) => edits.updateFrame({ shadow: v })}
        format={(v) => `${Math.round(v * 100)}%`}
      />
    </InspectorGroup>
  );
}

export function DetectPausesButton({
  tasks,
  hasCuts,
}: {
  tasks: InspectorContext["tasks"];
  hasCuts: boolean;
}) {
  return (
    <button
      type="button"
      className="btn btn-secondary pressable flex-1"
      disabled={tasks.analyzing}
      onClick={() => void tasks.detectSilences()}
    >
      {tasks.analyzing ? <Spinner /> : <Wand2 className="jiggle-icon" strokeWidth={1.75} />}
      {tasks.analyzing ? "Listening…" : hasCuts ? "Detect again" : "Detect pauses"}
    </button>
  );
}

function InOutCell({
  label,
  ms,
  title,
  onClick,
}: {
  label: string;
  ms: number;
  title: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="insp-inout-cell pressable" onClick={onClick} title={title}>
      <span className="insp-inout-k">{label}</span>
      <span className="mono tnum">{formatTimecode(ms)}</span>
    </button>
  );
}

function TrimGroup({ project, edits, tasks }: InspectorContext) {
  const { trim } = project;
  const summary = silenceSummary(trim, Boolean(project.demo_mode));
  return (
    <InspectorGroup title="Trim & speed" aside={<InspNum>{trim.speed}×</InspNum>}>
      <Segmented
        label="Playback speed"
        full
        value={trim.speed}
        onChange={(sp) => edits.updateProject({ trim: { ...trim, speed: sp } })}
        options={SPEEDS.map((v) => ({ value: v, label: <span className="tnum">{v}×</span> }))}
      />
      <div className="insp-inout">
        <InOutCell
          label="In"
          ms={trim.start_ms}
          title="Set in at playhead (I)"
          onClick={() => edits.setTrimPoint("in")}
        />
        <InOutCell
          label="Out"
          ms={trim.end_ms}
          title="Set out at playhead (O)"
          onClick={() => edits.setTrimPoint("out")}
        />
      </div>
      <p className="insp-note">
        {summary ?? "Find long pauses in your voice and mark them for removal."}
      </p>
      <div className="flex gap-1.5">
        <DetectPausesButton tasks={tasks} hasCuts={trim.cuts.length > 0} />
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable"
          aria-label="Reset trim and pauses"
          title="Reset trim and pauses"
          disabled={!isTrimDirty(trim, project.duration_ms)}
          onClick={() => edits.updateProject({ trim: resetTrim(trim, project.duration_ms) })}
        >
          <RotateCcw strokeWidth={1.75} />
        </button>
      </div>
    </InspectorGroup>
  );
}

function ChaptersGroup({ project, player }: InspectorContext) {
  const chapters = project.chapters ?? [];
  if (chapters.length === 0) return null;
  return (
    <InspectorGroup title="Chapters" aside={<InspNum>{chapters.length}</InspNum>}>
      <ul className="insp-list">
        {chapters.map((ch) => (
          <li key={ch.t_ms}>
            <button type="button" className="insp-list-row" onClick={() => player.seekTo(ch.t_ms)}>
              <InspNum>{rulerLabel(ch.t_ms)}</InspNum>
              <span className="min-w-0 flex-1 truncate">{ch.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </InspectorGroup>
  );
}

function DisplaysGroup({ view, edits }: InspectorContext) {
  if (!view.multiMonitor) return null;
  const switches = view.monitorSwitches.length;
  return (
    <InspectorGroup
      title="Displays"
      aside={<InspNum>{`${switches} switch${switches === 1 ? "" : "es"}`}</InspNum>}
    >
      <ul className="insp-list">
        {view.monitorTracks.map((t) => (
          <li key={t.name} className="insp-list-row is-static">
            <Monitor strokeWidth={1.75} className="insp-list-icon" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{t.name}</span>
            <InspNum>
              {t.width}×{t.height}
            </InspNum>
          </li>
        ))}
      </ul>
      <SliderField
        label="Switch transition"
        min={0}
        max={800}
        step={20}
        value={view.monitorTransitionMs}
        onChange={(v) => edits.updateProject({ monitor_transition_ms: v })}
        format={(v) => (v === 0 ? "Cut" : `${v} ms`)}
      />
    </InspectorGroup>
  );
}

export function CanvasTab(ctx: InspectorContext) {
  return (
    <>
      <ClipGroup {...ctx} />
      <BackdropGroup {...ctx} />
      <FrameGroup {...ctx} />
      <TrimGroup {...ctx} />
      <ChaptersGroup {...ctx} />
      <DisplaysGroup {...ctx} />
    </>
  );
}
