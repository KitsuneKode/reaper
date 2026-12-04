import { Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";
import { FORMAT_ROWS } from "@/lib/content";
import { SITE } from "@/lib/site";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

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

type FrameSpec = (typeof FRAMES)[number];

function Frame({ frame }: { frame: FrameSpec }) {
  const shot = (
    <Shot
      name={frame.name}
      widths={frame.widths}
      width={frame.w}
      height={984}
      sizes={
        frame.ratio === "16:9"
          ? "(min-width: 48rem) 45vw, 100vw"
          : "(min-width: 48rem) 20vw, (min-width: 40rem) 30vw, 18rem"
      }
      alt={frame.alt}
    />
  );
  return (
    <figure
      className={cn("min-w-0", frame.ratio !== "16:9" && "fmt-tile")}
      style={{ "--fmt-w": frame.w } as CSSProperties}
    >
      {frame.ratio === "9:16" ? (
        <div className="sand fmt-sand rounded-lg shadow-raised">
          <div className="w-full overflow-hidden rounded-sm shadow-pop">{shot}</div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg shadow-raised">{shot}</div>
      )}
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
      <div className="fmt-grid mt-12">
        <Frame frame={FRAMES[0]} />
        <div
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroller must be focusable for keyboard users
          tabIndex={0}
          role="group"
          aria-label="Follow framings: 9:16, 1:1 and 4:5"
          className="fmt-strip"
        >
          {FRAMES.slice(1).map((f) => (
            <Frame key={f.name} frame={f} />
          ))}
        </div>
      </div>
      <div className="mt-10 rounded-xl bg-card px-1 sm:px-0 light:bg-well">
        <table className="w-full text-left text-xs sm:text-sm">
          <caption className="sr-only">Some of Reaper’s export presets</caption>
          <thead className="text-ink-3">
            <tr>
              <th scope="col" className="px-1.5 pt-4 pb-2 whitespace-nowrap sm:px-5 font-normal">
                Format
              </th>
              <th scope="col" className="px-1.5 pt-4 pb-2 whitespace-nowrap sm:px-5 font-normal">
                Canvas
              </th>
              <th scope="col" className="px-1.5 pt-4 pb-2 whitespace-nowrap sm:px-5 font-normal">
                Frame rate
              </th>
              <th scope="col" className="px-1.5 pt-4 pb-2 whitespace-nowrap sm:px-5 font-normal">
                Bitrate
              </th>
            </tr>
          </thead>
          <tbody className="text-ink-1">
            {FORMAT_ROWS.map((r) => (
              <tr key={r.name}>
                <th scope="row" className="px-1.5 py-2.5 whitespace-nowrap sm:px-5 font-medium">
                  {r.name}
                </th>
                <td className="px-1.5 py-2.5 whitespace-nowrap sm:px-5 font-mono tabular">
                  {r.canvas}
                </td>
                <td className="px-1.5 py-2.5 whitespace-nowrap sm:px-5 font-mono tabular">
                  {r.fps} fps
                </td>
                <td className="px-1.5 py-2.5 whitespace-nowrap sm:px-5 font-mono tabular">
                  {r.bitrate}
                </td>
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
            className="text-ink-2 underline decoration-line-strong underline-offset-4 transition-ink hover:text-ink-1"
          >
            Read how framing and safe areas work
          </a>
        )}
      </p>
    </Section>
  );
}
