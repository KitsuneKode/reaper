import { Logo } from "@/components/logo";
import { ButtonLink } from "@/components/ui/button";
import { SITE } from "@/lib/site";

const LINKS = [
  { href: "#record", label: "Record" },
  { href: "#formats", label: "Formats" },
  { href: "#screenshots", label: "Screenshots" },
  { href: "#agents", label: "Agents" },
  { href: "#faq", label: "FAQ" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-40 bg-canvas/80 backdrop-blur-md">
      <nav aria-label="Main" className="wrap flex h-16 items-center justify-between gap-6">
        <a
          href="#top"
          className="-mx-2 inline-flex min-h-11 items-center rounded-md px-2 text-ink-1"
          aria-label="Reaper, back to top"
        >
          <Logo />
        </a>
        <ul className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a
                href={l.href}
                className="inline-flex min-h-11 items-center rounded-md px-3 text-sm text-ink-2 transition-ink hover:text-ink-1"
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          {SITE.repo && (
            <a
              href={SITE.repo}
              className="hidden min-h-11 items-center rounded-md px-3 text-sm text-ink-2 transition-ink hover:text-ink-1 sm:inline-flex"
            >
              GitHub
            </a>
          )}
          <ButtonLink href="#install" size="sm">
            Install
          </ButtonLink>
        </div>
      </nav>
    </header>
  );
}
