import { Code, Section } from "@/components/section";
import { Statement } from "@/components/statement";

export function Local() {
  return (
    <Section id="local" className="py-28 md:py-40">
      <h2 id="local-title" className="sr-only">
        Local and private
      </h2>
      <div className="max-w-4xl">
        <Statement text="Every take, project and export stays on your machine, in a folder you can open." />
        <p className="measure mt-10 text-lg/7 text-pretty text-ink-2">
          There’s no account to make and no cloud to sync with. The engine listens on{" "}
          <Code>127.0.0.1</Code> behind a token only your user can read, and recordings go to{" "}
          <Code>~/Videos/Reaper</Code>.
        </p>
      </div>
    </Section>
  );
}
