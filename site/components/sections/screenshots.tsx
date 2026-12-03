import { Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";
import { ANNOTATE_TOOLS } from "@/lib/content";

export function Screenshots() {
  return (
    <Section id="screenshots">
      <div className="grid gap-6 lg:grid-cols-12 lg:gap-16">
        <div className="flex flex-col gap-6 lg:col-span-6">
          <SectionTitle id="screenshots">Screenshots, marked up before you paste them</SectionTitle>
          <Lede>
            Capture a region, a window or the whole screen, and Quick Annotate opens on the frozen
            frame. Mark it up, copy the text out with OCR, then copy, save or pin a flattened copy.
            Open a screenshot in the studio editor instead and its marks stay editable.
          </Lede>
        </div>
        <div className="lg:col-span-6 lg:self-end">
          <ul
            className="grid grid-cols-2 gap-1 sm:grid-cols-5"
            aria-label="Quick Annotate tools and their keys"
          >
            {ANNOTATE_TOOLS.map((t) => (
              <li
                key={t.key}
                className="flex min-h-11 items-center gap-2.5 rounded-lg bg-card px-3 text-sm text-ink-2 light:bg-well"
              >
                <kbd className="kbd">{t.key}</kbd>
                {t.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figure className="mt-12">
        <div className="shot-frame">
          <Shot
            name="annotate"
            widths={[720, 1200, 1800, 2400]}
            width={2880}
            height={1800}
            sizes="(min-width: 76rem) 1200px, calc(100vw - 2rem)"
            alt="A screenshot of a pull request open in Reaper's screenshot editor, with a numbered amber box around the passing checks and an arrow to the merge button"
          />
        </div>
        <figcaption className="mt-3 text-sm text-pretty text-ink-3">
          The studio’s screenshot editor. Marks stay editable here, and it adds a Spotlight tool (L)
          that Quick Annotate doesn’t have.
        </figcaption>
      </figure>
    </Section>
  );
}
