import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SliderField, SwitchRow } from "../../../components/fields";
import { type InspectorContext, InspectorGroup, InspNum } from "./InspectorGroup";

const percent = (v: number) => `${Math.round(v * 100)}%`;

function CleanupGroup({ view, edits }: InspectorContext) {
  const mix = view.audioMix;
  return (
    <InspectorGroup
      title="Clean up"
      aside={
        <InspNum strong={mix.normalize_lufs}>
          {mix.normalize_lufs ? `${mix.target_lufs} LUFS` : "Raw"}
        </InspNum>
      }
    >
      <SwitchRow
        label="Voice denoise"
        hint="RNNoise on the mic track"
        checked={mix.denoise_mic}
        onChange={(v) => edits.updateAudioMix({ denoise_mic: v })}
      />
      <SwitchRow
        label="80 Hz rumble filter"
        hint="Removes desk thumps and hum"
        checked={mix.highpass_mic}
        onChange={(v) => edits.updateAudioMix({ highpass_mic: v })}
      />
      <SwitchRow
        label="Normalize loudness"
        hint="−16 LUFS, the podcast standard"
        checked={mix.normalize_lufs}
        onChange={(v) => edits.updateAudioMix({ normalize_lufs: v })}
      />
    </InspectorGroup>
  );
}

function LevelsGroup({ view, edits }: InspectorContext) {
  const mix = view.audioMix;
  return (
    <InspectorGroup title="Levels">
      <SliderField
        label="Mic level"
        min={0}
        max={2}
        step={0.05}
        value={mix.mic_gain}
        onChange={(v) => edits.updateAudioMix({ mic_gain: v })}
        format={percent}
      />
      <SliderField
        label="System level"
        min={0}
        max={2}
        step={0.05}
        value={mix.system_gain}
        onChange={(v) => edits.updateAudioMix({ system_gain: v })}
        format={percent}
      />
      <SwitchRow
        label="Auto-duck music"
        hint="Lowers music while you talk"
        checked={mix.auto_duck_music}
        onChange={(v) => edits.updateAudioMix({ auto_duck_music: v })}
      />
    </InspectorGroup>
  );
}

function StudioMixGroup({ tasks }: InspectorContext) {
  return (
    <InspectorGroup title="Studio mix">
      <p className="insp-note">
        Render a mastered preview with the chain above. Export uses the same mix.
      </p>
      <Button
        variant="secondary"
        className="w-full"
        disabled={tasks.mixing}
        onClick={() => void tasks.masterMix()}
      >
        {tasks.mixing ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Wand2 data-icon="inline-start" className="jiggle-icon" strokeWidth={1.75} />
        )}
        {tasks.mixing ? "Mastering…" : "Master studio mix"}
      </Button>
    </InspectorGroup>
  );
}

function PreviewGroup({ player }: InspectorContext) {
  const { muted, volume } = player;
  return (
    <InspectorGroup title="Preview" aside={<InspNum>{muted ? "Muted" : percent(volume)}</InspNum>}>
      <SliderField
        label="Volume"
        min={0}
        max={1}
        step={0.01}
        value={muted ? 0 : volume}
        onChange={(v) => player.setVolumeBoth(v)}
        format={percent}
      />
      <SwitchRow label="Mute preview" hint="M" checked={muted} onChange={player.toggleMute} />
    </InspectorGroup>
  );
}

export function AudioTab(ctx: InspectorContext) {
  return (
    <>
      <CleanupGroup {...ctx} />
      <LevelsGroup {...ctx} />
      <StudioMixGroup {...ctx} />
      <PreviewGroup {...ctx} />
    </>
  );
}
