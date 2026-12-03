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
            frame. Copy the text out with OCR, then copy, save or pin the result. Every shot also
            lands in the library, where its marks stay editable.
          </Lede>
        </div>
        <div className="lg:col-span-6 lg:self-end">
          <ul
            className="grid grid-cols-2 gap-1 sm:grid-cols-5"
            aria-label="Annotation tools and their keys"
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
      <div className="mt-12 shot-frame">
        <Shot
          name="annotate"
          widths={[720, 1200, 1800, 2400]}
          width={2880}
          height={1800}
          sizes="(min-width: 76rem) 1200px, calc(100vw - 2rem)"
          alt="A screenshot of a pull request open in Reaper's screenshot editor, with a numbered amber box around the passing checks and an arrow to the merge button"
        />
      </div>
    </Section>
  );
}
