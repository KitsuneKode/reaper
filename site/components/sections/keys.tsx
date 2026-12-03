import { Lede, Section, SectionTitle } from "@/components/section";
import { SHORTCUT_GROUPS } from "@/lib/content";

export function Keys() {
  return (
    <Section id="keys">
      <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="flex flex-col gap-6 lg:col-span-5">
          <SectionTitle id="keys">Made for the keyboard</SectionTitle>
          <Lede>
            <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd> opens the command menu from
            anywhere, and <kbd className="kbd">?</kbd> lists every shortcut. In the editor you can
            play, trim, cut and zoom without touching the mouse.
          </Lede>
        </div>
        <div className="grid gap-1 sm:grid-cols-2 lg:col-span-7">
          {SHORTCUT_GROUPS.map((g) => (
            <div key={g.title} className="rounded-xl bg-card p-5 light:bg-well sm:last:col-span-2">
              <h3 className="text-sm text-ink-3">{g.title}</h3>
              <dl className="mt-3 flex flex-col gap-2">
                {g.items.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-4">
                    <dt className="text-sm text-ink-1">{item.label}</dt>
                    <dd className="flex shrink-0 gap-1">
                      {item.keys.map((k) => (
                        <kbd key={k} className="kbd">
                          {k}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}
