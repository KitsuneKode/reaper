import { CopyButton } from "@/components/copy-button";
import { Code, Lede, Section, SectionTitle } from "@/components/section";
import { MCP_CONFIG, MCP_TOOLS } from "@/lib/content";
import { SITE } from "@/lib/site";

export function Agents() {
  return (
    <Section id="agents">
      <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="flex flex-col gap-6 lg:col-span-5">
          <SectionTitle id="agents">Hand the edit to an agent</SectionTitle>
          <Lede>
            <Code>reaper-mcp</Code> speaks MCP over stdio, so Claude Code, Codex or any MCP client
            can find silences in a take, patch the edit and render the export. The same actions run
            from <Code>reaper agent</Code> and the local HTTP API.
          </Lede>
          {SITE.docs.agents && (
            <a
              href={SITE.docs.agents}
              className="self-start text-sm text-ink-2 underline decoration-line-strong underline-offset-4 transition-ink hover:text-ink-1"
            >
              Read the agent API guide
            </a>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1 lg:col-span-7">
          <div className="rounded-xl bg-card light:bg-well">
            <div className="flex items-center justify-between gap-4 px-5 pt-4">
              <p className="text-xs text-ink-3">MCP client config</p>
              <CopyButton text={MCP_CONFIG} label="Copy the MCP config" />
            </div>
            <pre className="overflow-x-auto px-5 pt-3 pb-5 font-mono text-sm/6 text-ink-1">
              <code>{MCP_CONFIG}</code>
            </pre>
          </div>
          <div className="rounded-xl bg-card px-5 py-4 light:bg-well">
            <p className="text-xs text-ink-3">Tools</p>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 font-mono text-sm text-ink-2 sm:grid-cols-2">
              {MCP_TOOLS.map((t) => (
                <li key={t} className="truncate">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Section>
  );
}
