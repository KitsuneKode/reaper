import { Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";
import { FORMAT_ROWS } from "@/lib/content";
import { SITE } from "@/lib/site";

const FRAMES = [
  {
    name: "fmt-169",
    widths: [560, 1120],
    w: 1748,
    ratio: "16:9",
    alt: "16:9, the whole recording on a sand backdrop",
  },
  {
    name: "fmt-916",
    widths: [320, 552],
    w: 552,
    ratio: "9:16",
    alt: "9:16 with Follow, a vertical slice that tracks the cursor",
  },
  {
    name: "fmt-11",
    widths: [400, 800],
    w: 984,
    ratio: "1:1",
    alt: "1:1 with Follow, a square slice around the cursor",
  },
  {
    name: "fmt-45",
    widths: [400, 786],
    w: 786,
    ratio: "4:5",
    alt: "4:5 with Follow, a portrait slice around the cursor",
  },
] as const;

function Frame({ frame }: { frame: (typeof FRAMES)[number] }) {
  return (
    <figure className="min-w-0 first:col-span-3 md:first:col-span-1">
      <div className="overflow-hidden rounded-lg shadow-raised">
        <Shot
          name={frame.name}
          widths={frame.widths}
          width={frame.w}
          height={984}
          sizes={
            frame.ratio === "16:9"
              ? "(min-width: 48rem) 45vw, 100vw"
              : "(min-width: 48rem) 20vw, 30vw"
          }
          alt={frame.alt}
        />
      </div>
      <figcaption className="mt-2 font-mono text-xs text-ink-3 tabular">{frame.ratio}</figcaption>
    </figure>
  );
}

export function Formats() {
  return (
    <Section id="formats">
      <div className="grid gap-6 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <SectionTitle id="formats">One take, cut for every feed</SectionTitle>
        </div>
        <Lede className="lg:col-span-7">
          Pick a format and Reaper sets the canvas, frame rate and bitrate. On vertical cuts, Follow
          moves a 9:16 window with your cursor, and Show safe area marks where each app’s buttons
          will cover the frame. A cut that runs past a platform’s limit gets a note, never a block.
        </Lede>
      </div>
      <div className="fmt-grid mt-12 gap-3 md:gap-4">
        {FRAMES.map((f) => (
          <Frame key={f.name} frame={f} />
        ))}
      </div>
      <div className="mt-10 overflow-x-auto rounded-xl bg-card light:bg-well">
        <table className="w-full min-w-xl text-left text-sm">
          <caption className="sr-only">Some of Reaper’s export presets</caption>
          <thead className="text-ink-3">
            <tr>
              <th scope="col" className="px-5 pt-4 pb-2 font-normal">
                Format
              </th>
              <th scope="col" className="px-5 pt-4 pb-2 font-normal">
                Canvas
              </th>
              <th scope="col" className="px-5 pt-4 pb-2 font-normal">
                Frame rate
              </th>
              <th scope="col" className="px-5 pt-4 pb-2 font-normal">
                Bitrate
              </th>
            </tr>
          </thead>
          <tbody className="text-ink-1">
            {FORMAT_ROWS.map((r) => (
              <tr key={r.name}>
                <th scope="row" className="px-5 py-2.5 font-medium">
                  {r.name}
                </th>
                <td className="px-5 py-2.5 font-mono tabular">{r.canvas}</td>
                <td className="px-5 py-2.5 font-mono tabular">{r.fps} fps</td>
                <td className="px-5 py-2.5 font-mono tabular">{r.bitrate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-sm text-ink-3">
        Eleven presets in all, plus GIF.{" "}
        {SITE.docs.formats && (
          <a
            href={SITE.docs.formats}
            className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink-1"
          >
            Read how framing and safe areas work
          </a>
        )}
      </p>
    </Section>
  );
}
