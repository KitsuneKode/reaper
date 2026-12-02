import { Image, Monitor, Plus, RotateCcw, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SegmentedControl, SliderField, SwitchRow } from "../../../components/fields";
import { Hint } from "../../../components/hint";
import { fetchCurrentWallpaper, pickImageFile } from "../../../lib/bridge";
import { fileName } from "../../../lib/files";
import { BACKDROP_PRESETS, backdropCss, backdropOf } from "../../../lib/presets";
import { formatDuration, formatTimecode } from "../../../lib/spring";
import type { SpeedRamp } from "../../../lib/types";
import {
  BYTES_PER_MB,
  estimateShareBytes,
  FRAME_ASPECTS,
  SOCIAL_PRESETS,
  type SocialPresetId,
  SPEEDS,
} from "../constants";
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
          <Hint label={clipName}>
            <span className="block truncate text-xs ink-1">{clipName}</span>
          </Hint>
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
  const [loadingWp, setLoadingWp] = useState(false);
  const [pickingImg, setPickingImg] = useState(false);
  const label =
    backdrop.kind === "image"
      ? fileName(backdrop.image_path) || "Image"
      : (BACKDROP_PRESETS.find((b) => b.preset_id === backdrop.preset_id)?.label ?? "Custom");

  const applyWallpaper = async () => {
    setLoadingWp(true);
    try {
      const wp = await fetchCurrentWallpaper();
      edits.updateProject({
        backdrop: {
          ...backdrop,
          kind: "image",
          preset_id: "wallpaper",
          image_path: wp.path,
          image_blur: backdrop.image_blur ?? 0.35,
        },
      });
    } catch {
      // ignore if awww/swww not active
    } finally {
      setLoadingWp(false);
    }
  };

  const browseImage = async () => {
    setPickingImg(true);
    try {
      const picked = await pickImageFile();
      if (picked.path) {
        edits.updateProject({
          backdrop: {
            ...backdrop,
            kind: "image",
            preset_id: "custom-image",
            image_path: picked.path,
            image_blur: backdrop.image_blur ?? 0.25,
          },
        });
      }
    } finally {
      setPickingImg(false);
    }
  };

  return (
    <InspectorGroup title="Backdrop" aside={<span className="insp-meta">{label}</span>}>
      <div className="insp-swatches" role="radiogroup" aria-label="Backdrop">
        {BACKDROP_PRESETS.map((b) => (
          <Hint key={b.preset_id} label={b.label}>
            <button
              type="button"
              role="radio"
              aria-checked={backdrop.kind !== "image" && backdrop.preset_id === b.preset_id}
              aria-label={b.label}
              className="swatch"
              style={{ background: backdropCss(b) }}
              onClick={() =>
                edits.updateProject({
                  backdrop: { ...backdropOf(b, backdrop.halftone), image_path: null },
                })
              }
            />
          </Hint>
        ))}
      </div>
      <div className="flex gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          disabled={loadingWp}
          onClick={() => void applyWallpaper()}
        >
          {loadingWp ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Sparkles data-icon="inline-start" strokeWidth={1.75} />
          )}
          Wallpaper
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          disabled={pickingImg}
          onClick={() => void browseImage()}
        >
          {pickingImg ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Image data-icon="inline-start" strokeWidth={1.75} />
          )}
          Image…
        </Button>
      </div>
      {backdrop.kind === "image" && (
        <SliderField
          label="Backdrop blur"
          min={0}
          max={1}
          step={0.02}
          value={backdrop.image_blur ?? 0}
          onChange={(v) => edits.updateProject({ backdrop: { ...backdrop, image_blur: v } })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
      )}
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
    <InspectorGroup
      title="Frame"
      aside={
        <InspNum>
          {view.geo.outW}×{view.geo.outH} · {fitPct}% fit
        </InspNum>
      }
    >
      <SegmentedControl
        label="Canvas aspect"
        full
        size="sm"
        value={project.frame.aspect}
        onChange={(aspect) => edits.updateFrame({ aspect })}
        options={FRAME_ASPECTS}
      />
      <SwitchRow
        label="Browser bar"
        checked={Boolean(project.frame.browser_bar)}
        onChange={(v) => edits.updateFrame({ browser_bar: v })}
      />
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
      <SliderField
        label="3D zoom tilt"
        min={0}
        max={1}
        step={0.02}
        value={project.frame.tilt ?? 0}
        onChange={(v) => edits.updateFrame({ tilt: v })}
        format={(v) => `${Math.round(v * 100)}%`}
      />
    </InspectorGroup>
  );
}

function socialFitNote(durationMs: number, maxBytes: number, height: number, fps: number) {
  const bytes = estimateShareBytes(durationMs, height, fps);
  const mb = (bytes / BYTES_PER_MB).toFixed(1);
  return bytes <= maxBytes
    ? `About ${mb} MB, inside GitHub’s 10 MB limit.`
    : `About ${mb} MB at full quality. Export lowers the bitrate to aim for 10 MB; trim it under a minute to keep it sharp.`;
}

function SocialGroup({ project, social, onSocialPreset }: InspectorContext) {
  const out = trimmedDurationMs(project.trim) / Math.max(0.25, project.trim.speed);
  return (
    <InspectorGroup title="Share to" aside={social ? <InspNum>{social.label}</InspNum> : undefined}>
      <SegmentedControl<SocialPresetId>
        label="Social preset"
        variant="pill"
        size="xs"
        value={social?.id ?? null}
        onChange={(id) => {
          const next = SOCIAL_PRESETS.find((s) => s.id === id);
          if (next) onSocialPreset(next);
        }}
        options={SOCIAL_PRESETS.map((s) => ({ value: s.id, label: s.label, hint: s.hint }))}
      />
      {social?.maxBytes ? (
        <p className="insp-note tnum">
          {socialFitNote(out, social.maxBytes, social.maxHeight, social.fps ?? project.fps)}
        </p>
      ) : (
        <p className="insp-note">Sets the canvas and the export size in one click.</p>
      )}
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
    <Button
      variant="secondary"
      className="flex-1"
      disabled={tasks.analyzing}
      onClick={() => void tasks.detectSilences()}
    >
      {tasks.analyzing ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <Wand2 data-icon="inline-start" className="jiggle-icon" strokeWidth={1.75} />
      )}
      {tasks.analyzing ? "Listening…" : hasCuts ? "Detect again" : "Detect pauses"}
    </Button>
  );
}

function InOutCell({
  label,
  ms,
  hint,
  shortcut,
  onClick,
}: {
  label: string;
  ms: number;
  hint: string;
  shortcut: string;
  onClick: () => void;
}) {
  return (
    <Hint label={hint} keys={[shortcut]}>
      <button type="button" className="insp-inout-cell pressable" onClick={onClick}>
        <span className="insp-inout-k">{label}</span>
        <span className="mono tnum">{formatTimecode(ms)}</span>
      </button>
    </Hint>
  );
}

function TrimGroup({ project, edits, tasks, player }: InspectorContext) {
  const { trim } = project;
  const ramps = trim.speed_ramps ?? [];
  const summary = silenceSummary(trim, Boolean(project.demo_mode));
  const addRamp = (speed: number) => {
    const start = Math.max(trim.start_ms, Math.round(player.playheadRef.current));
    const end = Math.min(trim.end_ms, start + 3000);
    if (end <= start + 250) return;
    const next: SpeedRamp = { id: `ramp-${Date.now()}`, start_ms: start, end_ms: end, speed };
    edits.updateProject({
      trim: {
        ...trim,
        speed_ramps: [...ramps, next].toSorted((a, b) => a.start_ms - b.start_ms),
      },
    });
  };
  const removeRamp = (id: string) => {
    edits.updateProject({
      trim: { ...trim, speed_ramps: ramps.filter((r) => r.id !== id) },
    });
  };
  return (
    <InspectorGroup title="Trim & speed" aside={<InspNum>{trim.speed}×</InspNum>}>
      <SegmentedControl
        label="Playback speed"
        full
        value={trim.speed}
        onChange={(sp) => edits.updateProject({ trim: { ...trim, speed: sp } })}
        options={SPEEDS.map((v) => ({ value: v, label: <span className="tnum">{v}×</span> }))}
      />
      <div className="flex gap-1.5">
        <Button variant="secondary" size="sm" className="flex-1" onClick={() => addRamp(2)}>
          <Plus data-icon="inline-start" strokeWidth={2} />
          2× span
        </Button>
        <Button variant="secondary" size="sm" className="flex-1" onClick={() => addRamp(4)}>
          <Plus data-icon="inline-start" strokeWidth={2} />
          4× span
        </Button>
      </div>
      {ramps.length > 0 && (
        <ul className="insp-list">
          {ramps.map((r) => (
            <li key={r.id} className="flex items-center gap-1">
              <button
                type="button"
                className="insp-list-row flex-1"
                onClick={() => player.seekTo(r.start_ms)}
              >
                <InspNum strong>{r.speed}×</InspNum>
                <span className="min-w-0 flex-1 truncate tnum">
                  {formatTimecode(r.start_ms)} – {formatTimecode(r.end_ms)}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${r.speed}× ramp`}
                onClick={() => removeRamp(r.id)}
              >
                <Trash2 strokeWidth={1.75} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="insp-inout">
        <InOutCell
          label="In"
          ms={trim.start_ms}
          hint="Set in at playhead"
          shortcut="I"
          onClick={() => edits.setTrimPoint("in")}
        />
        <InOutCell
          label="Out"
          ms={trim.end_ms}
          hint="Set out at playhead"
          shortcut="O"
          onClick={() => edits.setTrimPoint("out")}
        />
      </div>
      <p className="insp-note">
        {summary ?? "Find long pauses in your voice and mark them for removal."}
      </p>
      <div className="flex gap-1.5">
        <DetectPausesButton tasks={tasks} hasCuts={trim.cuts.length > 0} />
        <Hint label="Reset trim and pauses">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Reset trim and pauses"
            disabled={!isTrimDirty(trim, project.duration_ms)}
            onClick={() => edits.updateProject({ trim: resetTrim(trim, project.duration_ms) })}
          >
            <RotateCcw strokeWidth={1.75} />
          </Button>
        </Hint>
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
          <li key={t.name} className="insp-list-row">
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
      <SocialGroup {...ctx} />
      <BackdropGroup {...ctx} />
      <FrameGroup {...ctx} />
      <TrimGroup {...ctx} />
      <ChaptersGroup {...ctx} />
      <DisplaysGroup {...ctx} />
    </>
  );
}
