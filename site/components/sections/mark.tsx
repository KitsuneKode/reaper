import { Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";

export function Mark() {
  return (
    <Section id="mark">
      <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="plate grain flex items-center justify-center rounded-xl p-6 sm:p-12 lg:col-span-7">
          <div className="w-full max-w-md overflow-hidden rounded-lg shadow-pop">
            <Shot
              name="mark"
              widths={[606]}
              width={606}
              height={276}
              sizes="(min-width: 30rem) 28rem, calc(100vw - 5rem)"
              alt="The bottom-right corner of an export: the camera bubble and the Shot on REAPER mark"
            />
          </div>
        </div>
        <div className="flex flex-col gap-6 lg:col-span-5">
          <SectionTitle id="mark">Shot on REAPER, until you turn it off</SectionTitle>
          <Lede>
            Videos and GIFs carry a small mark in the corner of the safe area, sized to 6% of the
            frame’s shorter side. To turn it off, hold the Shot on REAPER row in the export menu for
            0.7 seconds. Reaper keeps that as your default, and each project remembers the choice it
            was exported with. Screenshots never carry it.
          </Lede>
        </div>
      </div>
    </Section>
  );
}
