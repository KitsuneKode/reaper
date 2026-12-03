import { Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";

const FACTS = [
  {
    title: "Trim and cut",
    body: "I and O set the ends. S cuts a pause, and Detect pauses finds the dead air.",
  },
  {
    title: "Speed ramps",
    body: "Play a slow stretch at 2× or 4× and leave the rest of the take alone.",
  },
  {
    title: "Voice-over",
    body: "Record from the playhead. Each take gets its own track, with mute and solo.",
  },
  {
    title: "Clean audio",
    body: "RNNoise on the mic, an 80 Hz rumble filter, levelled to −16 LUFS.",
  },
];

export function Edit() {
  return (
    <Section id="edit">
      <div className="flex flex-col gap-6">
        <SectionTitle id="edit">Cut it, speed it up, talk over it</SectionTitle>
        <Lede>
          The timeline holds the take, its audio and its zooms in one place. Edits are saved in the
          project, and the recording itself is never rewritten.
        </Lede>
      </div>
      <div className="mt-12 overflow-hidden rounded-xl shadow-pop">
        <Shot
          name="timeline"
          widths={[1200, 2400]}
          width={2880}
          height={470}
          sizes="(min-width: 76rem) 1200px, calc(100vw - 2rem)"
          alt="Reaper's timeline: the video track with trim handles, the voice and system audio waveform, and two zoom pills at 1.6× and 1.8×"
        />
      </div>
      <dl className="mt-4 grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
        {FACTS.map((f) => (
          <div key={f.title} className="flex flex-col gap-1.5 rounded-lg bg-card p-5 light:bg-well">
            <dt className="text-base font-medium text-ink-1">{f.title}</dt>
            <dd className="text-sm text-pretty text-ink-2">{f.body}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
