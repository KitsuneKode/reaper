import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";

export const metadata: Metadata = {
  title: "The Reaper blog",
  description: "Build logs and notes from the Reaper project.",
  alternates: { canonical: "/blog" },
};

export default function BlogIndex() {
  return (
    <>
      <header className="wrap flex items-center justify-between py-6">
        <Link href="/" aria-label="Reaper home" className="text-ink-1 transition-colors hover:text-primary-ink">
          <Logo />
        </Link>
        <Link href="/" className="text-sm text-ink-3 transition-colors hover:text-ink-1">
          ← Back to reaper
        </Link>
      </header>
      <main id="main" className="wrap pb-24">
        <div className="mx-auto max-w-prose pt-10 md:pt-16">
          <h1 className="text-title font-medium text-balance text-ink-1">Build logs</h1>
          <ul className="mt-10 flex flex-col gap-8">
            <li>
              <Link
                href="/blog/building-reaper-with-kiro/"
                className="group block rounded-xl border border-line bg-card p-6 transition-colors hover:border-line-strong"
              >
                <p className="font-mono text-xs tracking-widest text-primary-ink uppercase">
                  Build log · December 2026
                </p>
                <p className="mt-3 text-xl/7 font-medium text-balance text-ink-1 transition-colors group-hover:text-primary-ink">
                  I built a Linux screen studio in four days with a crew of AI agents — then it
                  filmed its own demo
                </p>
                <p className="mt-2 text-base/7 text-ink-3">9 min read</p>
              </Link>
            </li>
          </ul>
        </div>
      </main>
    </>
  );
}
