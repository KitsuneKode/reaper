import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Built in four days: the Reaper build log",
  description:
    "How one developer and a crew of AI agents built a native Linux screen studio in four days — capture engine, Vulkan compositor, local AI editing, agent control — and what the honest final mile looked like.",
  alternates: { canonical: "/blog/building-reaper-with-kiro" },
  openGraph: {
    type: "article",
    url: "/blog/building-reaper-with-kiro",
    title: "Built in four days: the Reaper build log",
    description:
      "A native Linux screen studio in four days, built by one developer orchestrating a crew of AI agents — with Kiro anchoring the spec-driven final mile.",
  },
};

function H2({ children, id }: { children: ReactNode; id: string }) {
  return (
    <h2 id={id} className="mt-14 text-2xl/8 font-medium text-balance text-ink-1">
      {children}
    </h2>
  );
}

function P({ children }: { children: ReactNode }) {
  return <p className="mt-5 text-lg/8 text-pretty text-ink-2">{children}</p>;
}

function Inline({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-sm bg-well px-1.5 py-0.5 font-mono text-code text-ink-1">
      {children}
    </code>
  );
}

function Pull({ children }: { children: ReactNode }) {
  return (
    <blockquote className="mt-8 border-l-2 border-primary pl-5 text-xl/8 font-medium text-pretty text-ink-1">
      {children}
    </blockquote>
  );
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="text-primary-ink underline decoration-primary-line underline-offset-4 transition-colors hover:decoration-primary"
    >
      {children}
    </a>
  );
}

const jsonLdArticle = {
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline:
    "I built a Linux screen studio in four days with a crew of AI agents — then it filmed its own demo",
  datePublished: "2026-12-04",
  author: { "@type": "Person", name: "KitsuneKode" },
  publisher: { "@type": "Organization", name: "Reaper" },
};

export default function BlogPage() {
  return (
    <>
      <header className="wrap flex items-center justify-between py-6">
        <Link
          href="/"
          aria-label="Reaper home"
          className="text-ink-1 transition-colors hover:text-primary-ink"
        >
          <Logo />
        </Link>
        <Link href="/" className="text-sm text-ink-3 transition-colors hover:text-ink-1">
          ← Back to reaper
        </Link>
      </header>

      <main id="main" className="wrap pb-24">
        <article className="mx-auto max-w-prose pt-10 md:pt-16">
          <p className="font-mono text-xs tracking-widest text-primary-ink uppercase">
            Build log · December 2026
          </p>
          <h1 className="mt-4 text-title font-medium text-balance text-ink-1">
            I built a Linux screen studio in four days with a crew of AI agents — then it filmed its
            own demo
          </h1>
          <p className="mt-5 text-lg/8 text-pretty text-ink-3">
            By KitsuneKode · 9 min read · <A href={SITE.repoUrl}>the source is MIT, on GitHub</A>
          </p>

          <P>
            On December 1st I started a project with an unreasonable scope: a native Linux screen
            recorder with a GPU compositor, local AI editing, and agent control — the kind of thing
            that takes a team months. On December 4th it exported its own demo video. This is the
            honest build log: what the agents were good at, what they were bad at, and the part of
            the process nobody writes about — the final mile.
          </P>

          <H2 id="day-1">Day 1: the impossible parts first</H2>
          <P>
            The bet was simple: AI coding agents have collapsed the cost of the parts that used to
            kill solo projects. Wayland capture plumbing. Vulkan compositing. A React studio UI.
            Each of these is a specialty; a crew of agents doesn&apos;t care about specialties.
          </P>
          <P>
            So the first day went at the riskiest component — capture on Hyprland. Linux screen
            recording is a fragmented mess of portals, pipewire streams, and compositor-specific
            behavior, and I wanted one thing no existing tool gave me: capture that records not just
            pixels but <em>events</em> — every click, every cursor position, every keystroke timing
            — because a machine can only edit what it can measure. By evening the capture engine was
            writing frames and the click telemetry sidecar was real JSON. The pill — the little
            floating control overlay — came up the same night, drawn with Cairo on a layer-shell
            surface with no GL context of its own, because a recording tool that captures its own
            overlay is a tool that ruins takes.
          </P>
          <Pull>
            A machine can only edit what it can measure. So the recorder records more than pixels.
          </Pull>

          <H2 id="day-2-3">Days 2–3: the compositor and the studio</H2>
          <P>
            The middle days were the Vulkan compositor and the React studio, built in parallel by
            separate agent sessions. The compositor is where the edit decision list becomes pixels:
            zoom keyframes, cursor smoothing, camera bubbles, caption burns, all rendered on the
            GPU, all in 10-bit where the pipeline allows.
          </P>
          <P>
            The trap with a split brain like this — a Rust renderer and a TypeScript preview — is
            that the preview and the export slowly stop agreeing, and every user trusts the preview.
            The fix ended up being my favorite engineering artifact of the whole project:{" "}
            <strong className="font-medium text-ink-1">golden fixtures</strong>. The motion math —
            easing, keyframe interpolation, zoom windows — is written once in Rust and once in
            TypeScript, and both implementations are tested against the same fixture files. If the
            two ever disagree by a single coefficient, CI fails. Preview and export can never drift,
            because the test suite is the contract.
          </P>
          <P>
            Meanwhile the studio itself came together as a real editor: timeline, zoom blocks,
            silence regions, caption tracks, aspect reframing for vertical output. Not a mockup — a
            working UI over the real project format.
          </P>

          <H2 id="day-4">Day 4: the final mile, spec-driven</H2>
          <P>
            Here&apos;s the part most build logs skip. Speed-running with agents leaves a specific
            class of damage: <em>drift</em>. The README documented flags that had been renamed
            mid-sprint. Install instructions described a binary layout from two days ago. Nobody
            owned the gaps, because every agent session started fresh and moved on.
          </P>
          <P>
            Speed had built the body. What the project needed now was a nervous system — something
            persistent that outlived any single session. So I ran the final mile differently, with
            Kiro.
          </P>
          <P>
            First, Kiro read the entire workspace — the Rust crates, the React studio, the design
            briefs — and wrote the project&apos;s{" "}
            <A href={`${SITE.repoUrl}/tree/main/.kiro/steering`}>steering documents</A>: the crate
            dependency rules, the zero-GL-context overlay constraint, the lint bar, the
            golden-fixture parity requirement. Not boilerplate — the actual constitution of the
            repo, extracted from what the code really does.
          </P>
          <P>
            Then it wrote a{" "}
            <A href={`${SITE.repoUrl}/tree/main/.kiro/specs/final-mile-polish`}>
              spec for the polish batch
            </A>{" "}
            in EARS notation — requirements with acceptance criteria, a design grounded in the crate
            boundaries, a task list — and implemented the first task itself: diffing the README
            against the real CLI definitions and fixing every stale flag it found. Drift, closed out
            by contract instead of by memory.
          </P>
          <Pull>
            High-velocity agent coding builds the body. Steering documents and specs are what keep
            it honest.
          </Pull>

          <H2 id="the-twist">The twist</H2>
          <P>
            The demo video for this project was captured by its own pill overlay, auto-cut by its
            own silence detection, captioned by its own local whisper, reframed to vertical by its
            own cursor tracking — and the edit itself was driven by an agent over the project&apos;s
            MCP server. Eleven silence regions. Fifty-five seconds of dead air gone. Every cut.
          </P>
          <P>
            Reaper is, as far as I know, the only entrant in its category whose demo was edited by
            the product itself. Watch it and you are watching the test suite.
          </P>

          <H2 id="honest-takeaways">Honest takeaways</H2>
          <P>
            Agents are extraordinary at breadth. Four days, one human, and a scope spanning systems
            programming, GPU rendering, local ML inference, mobile camera pairing, and a React
            editor — that sentence was absurd a year ago. But breadth is all you get for free.
          </P>
          <P>
            What you don&apos;t get is memory. Left alone, every session optimizes its own diff and
            the project accrues contradiction: docs lying about flags, architectural rules eroding
            one convenience at a time. The fix is boring and it works: write the constitution down.
            Steering documents, specs with acceptance criteria, fixtures that make preview and
            export provably identical. The <Inline>.kiro/</Inline> directory isn&apos;t ceremony —
            it&apos;s the artifact every future session, human or agent, now starts from.
          </P>
          <P>
            Four days. One developer. A crew of agents. And a studio that, when it was time to
            demonstrate itself, did the honest thing and demonstrated itself.
          </P>

          <div className="mt-16 rounded-xl border border-line bg-card p-6">
            <p className="font-mono text-xs tracking-widest text-ink-3 uppercase">The artifacts</p>
            <ul className="mt-4 flex flex-col gap-2.5 text-base/7">
              <li>
                <A href={SITE.repoUrl}>github.com/KitsuneKode/reaper</A> — the source, MIT licensed
              </li>
              <li>
                <A href={`${SITE.repoUrl}/tree/main/.kiro/steering`}>.kiro/steering/</A> — the
                steering documents Kiro wrote from the codebase
              </li>
              <li>
                <A href={`${SITE.repoUrl}/tree/main/.kiro/specs/final-mile-polish`}>
                  .kiro/specs/final-mile-polish/
                </A>{" "}
                — the EARS spec and the drift fixes it produced
              </li>
              <li>
                <A href="/">reaper.kitsunekode.in</A> — the product site and install instructions
              </li>
            </ul>
          </div>

          <p className="mt-14 border-t border-line pt-8 text-base/7 text-ink-3">
            Reaper is open source and local-first. If you run Hyprland,{" "}
            <A href="/#install">the install is one command</A> — and if you break something,{" "}
            <A href={`${SITE.repoUrl}/issues`}>the issue tracker is open</A>.
          </p>
        </article>
      </main>

      <script
        type="application/ld+json"
        // oxlint-disable-next-line react/no-danger -- JSON-LD built from static constants
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdArticle).replace(/</g, "\\u003c") }}
      />
    </>
  );
}
