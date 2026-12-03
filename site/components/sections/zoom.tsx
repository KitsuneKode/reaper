import { Lede, Section, SectionTitle } from "@/components/section";
import { Shot } from "@/components/shot";
import { ZoomDemo } from "@/components/zoom-demo";

export function Zoom() {
  return (
    <Section id="zoom">
      <div className="grid gap-6 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <SectionTitle id="zoom">Zooms that land where you clicked</SectionTitle>
        </div>
        <Lede className="lg:col-span-7">
          Each click becomes a zoom that eases in and back out. The cursor glides instead of
          twitching, and you choose its size, its style, click highlights and an on-screen label for
          the keys you press. Every zoom is a pill on the timeline you can drag, stretch or delete.
        </Lede>
      </div>
      <div className="mt-12 grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <ZoomDemo />
        </div>
        <div className="mx-auto w-full max-w-xl overflow-hidden rounded-xl shadow-raised lg:col-span-4 lg:mx-0 lg:max-w-none">
          <Shot
            name="motion"
            widths={[592]}
            width={592}
            height={656}
            sizes="(min-width: 64rem) 22rem, (min-width: 36rem) 36rem, calc(100vw - 2rem)"
            className="lg:h-full"
            imgClassName="lg:h-full lg:object-cover lg:object-top"
            alt="The Motion tab: two auto zooms at 1.6× and 1.8×, with cursor smoothing, click highlights and keystrokes switched on"
          />
        </div>
      </div>
    </Section>
  );
}
