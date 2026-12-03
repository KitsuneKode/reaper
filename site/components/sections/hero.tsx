import { Shot } from "@/components/shot";
import { ButtonLink } from "@/components/ui/button";
import { SOURCE_AT_LAUNCH } from "@/lib/content";
import { SITE } from "@/lib/site";

export function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="pt-14 md:pt-20">
      <div className="wrap">
        <div className="flex max-w-3xl flex-col gap-6">
          <h1 id="hero-title" className="text-display font-medium text-balance text-ink-1">
            Launch videos from your Linux desktop
          </h1>
          <p className="enter enter-delay-1 measure text-lg/7 text-pretty text-ink-2 md:text-xl/8">
            Reaper records your screen, camera and voice, zooms in where you click and exports on
            your GPU. Every take stays on your disk.
          </p>
          <div className="enter enter-delay-2 flex flex-wrap items-center gap-3">
            <ButtonLink href="#install" size="lg">
              Install Reaper
            </ButtonLink>
            {SITE.repo ? (
              <ButtonLink href={SITE.repo} variant="line" size="lg">
                Read the source
              </ButtonLink>
            ) : (
              <p className="px-2 text-sm text-ink-3">{SOURCE_AT_LAUNCH}</p>
            )}
          </div>
          <p className="enter enter-delay-3 text-sm text-ink-3">
            Open source under the {SITE.licence} licence, made for Hyprland. Version{" "}
            <span className="font-mono tabular">{SITE.version}</span>.
          </p>
        </div>
      </div>
      <div className="wrap mt-12 md:mt-16">
        <div className="plate grain overflow-hidden rounded-t-xl px-3 pt-3 sm:px-8 sm:pt-8 lg:px-14 lg:pt-14">
          <div className="enter-lift shot-frame rounded-b-none">
            <Shot
              name="hero"
              widths={[720, 1200, 1800, 2400]}
              width={2880}
              height={1800}
              priority
              sizes="(min-width: 76rem) 1088px, calc(100vw - 3.5rem)"
              alt="Reaper's editor: a recording of a code editor on a sand backdrop, the format and backdrop inspector on the right, and a timeline with two auto zooms and the voice and system audio track"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
