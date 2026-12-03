import { Section } from "@/components/section";
import { Statement } from "@/components/statement";

const PLACES = [
  { what: "Raw takes and projects", where: "~/.local/share/reaper" },
  { what: "Exports", where: "~/Videos/Reaper" },
  { what: "The engine", where: "127.0.0.1, behind a token only your user can read" },
];

export function Local() {
  return (
    <Section id="local">
      <h2 id="local-title" className="sr-only">
        Local and private
      </h2>
      <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-16">
        <div className="flex flex-col gap-8 lg:col-span-7">
          <Statement text="Every take, project and export stays on your machine, in a folder you can open." />
          <p className="measure text-lg/7 text-pretty text-ink-2">
            There’s no account to make and no cloud to sync with. Raw takes and projects stay in
            your data folder, and only exports go to your Videos folder.
          </p>
        </div>
        <dl className="flex flex-col gap-1 lg:col-span-5">
          {PLACES.map((p) => (
            <div
              key={p.what}
              className="flex flex-col gap-1.5 rounded-lg bg-card p-5 light:bg-well"
            >
              <dt className="text-sm text-ink-3">{p.what}</dt>
              <dd className="font-mono text-sm text-pretty break-words text-ink-1">{p.where}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}
