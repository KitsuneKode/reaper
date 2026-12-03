import { CopyButton } from "@/components/copy-button";
import { Lede, Section, SectionTitle } from "@/components/section";
import { ButtonLink } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { INSTALL } from "@/lib/content";
import { SITE } from "@/lib/site";

function Commands({ text, label }: { text: string; label: string }) {
  return (
    <div className="rounded-xl bg-card light:bg-well">
      <div className="flex items-center justify-between gap-4 px-5 pt-4">
        <p className="font-mono text-xs text-ink-3">Terminal</p>
        <CopyButton text={text} label={label} />
      </div>
      <pre className="overflow-x-auto px-5 pt-3 pb-5 font-mono text-sm/6 text-ink-1">
        <code>{text}</code>
      </pre>
    </div>
  );
}

export function Install() {
  return (
    <Section id="install">
      <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="flex flex-col gap-6 lg:col-span-5">
          <SectionTitle id="install">Install Reaper</SectionTitle>
          <Lede>
            Reaper is alpha software for Arch Linux and Hyprland. It isn’t on the AUR yet, so build
            the package from the repository or run it from source.
          </Lede>
          <p className="text-sm text-pretty text-ink-3">
            Needs gpu-screen-recorder, ffmpeg, gtk4-layer-shell and PipeWire. Hyprland supplies
            window shapes and the cursor log for auto zoom.
          </p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={SITE.repo} size="lg">
              Get Reaper on GitHub
            </ButtonLink>
          </div>
        </div>
        <Tabs defaultValue="pkgbuild" className="min-w-0 lg:col-span-7">
          <TabsList aria-label="Install method">
            <TabsTrigger value="pkgbuild">Arch package</TabsTrigger>
            <TabsTrigger value="source">From source</TabsTrigger>
            <TabsTrigger value="aur">AUR</TabsTrigger>
          </TabsList>
          <TabsContent value="pkgbuild">
            <Commands text={INSTALL.pkgbuild} label="Copy the package build commands" />
          </TabsContent>
          <TabsContent value="source">
            <Commands text={INSTALL.source} label="Copy the build from source commands" />
          </TabsContent>
          <TabsContent value="aur">
            <div className="flex flex-col gap-4 rounded-xl bg-card p-5 light:bg-well">
              <p className="text-sm text-pretty text-ink-2">
                <span className="font-mono text-ink-1">reaper-studio</span> isn’t published on the
                AUR yet. Once it is, this is the whole install:
              </p>
              <pre className="font-mono text-sm text-ink-3">
                <code>{INSTALL.aur}</code>
              </pre>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </Section>
  );
}
