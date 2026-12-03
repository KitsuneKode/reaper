import { MicIcon, MonitorIcon, Volume2Icon, WebcamIcon } from "lucide-react";
import { Code, Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";

const TRACKS = [
  { Icon: MonitorIcon, label: "Screen, a window or a region" },
  { Icon: WebcamIcon, label: "Webcam, or your phone as one" },
  { Icon: MicIcon, label: "Microphone" },
  { Icon: Volume2Icon, label: "System audio" },
];

export function Record() {
  return (
    <Section id="record">
      <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="flex flex-col gap-6 lg:col-span-5">
          <SectionTitle id="record">Record every track from one pill</SectionTitle>
          <Lede>
            The pill floats on its own layer and hides itself from recordings on the same monitor,
            so it never lands in your take. Each source records to its own file, and Reaper logs
            your cursor, clicks and keys from Hyprland while you work.
          </Lede>
          <p className="text-sm text-ink-3">
            Bind it once: <Code>bind = SUPER SHIFT, K, exec, reaper pill</Code>
          </p>
        </div>
        <div className="flex flex-col gap-3 lg:col-span-7">
          <div className="plate grain flex items-center justify-center rounded-xl px-4 py-16 sm:px-10 sm:py-24">
            <div className="w-full max-w-md overflow-hidden rounded-full shadow-pop">
              <Shot
                name="pill"
                widths={[403, 806]}
                width={806}
                height={94}
                sizes="(min-width: 30rem) 28rem, calc(100vw - 4rem)"
                alt="The Reaper pill: region, window and screen sources, screenshot and video modes, microphone, camera and the Record button"
              />
            </div>
          </div>
          <ul className="grid gap-1 sm:grid-cols-2">
            {TRACKS.map(({ Icon, label }) => (
              <li
                key={label}
                className="flex min-h-12 items-center gap-3 rounded-lg bg-card px-4 text-sm text-ink-2 light:bg-well"
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}
