import { Logo } from "@/components/logo";
import { SITE } from "@/lib/site";

const LINKS = [
  { href: SITE.repo, label: "Source on GitHub" },
  { href: SITE.docs.agents, label: "Agent API" },
  { href: SITE.docs.formats, label: "Formats guide" },
  { href: SITE.docs.troubleshooting, label: "Troubleshooting" },
  { href: SITE.docs.issues, label: "Report a bug" },
  { href: SITE.docs.licence, label: "MIT licence" },
];

export function Footer() {
  return (
    <footer className="pt-12 pb-16">
      <div className="wrap">
        <div className="flex flex-col gap-10 rounded-xl bg-card p-6 sm:p-10 light:bg-well md:flex-row md:justify-between">
          <div className="flex max-w-xs flex-col gap-3">
            <Logo />
            <p className="text-sm text-pretty text-ink-3">
              Screen recorder, screenshot tool and launch-video studio for Linux.
            </p>
          </div>
          <nav aria-label="Footer">
            <ul className="grid grid-cols-2 gap-x-10 gap-y-1 sm:grid-cols-3">
              {LINKS.map((l) => (
                <li key={l.label}>
                  <a
                    href={l.href}
                    className="inline-flex min-h-11 items-center text-sm text-ink-2 transition-colors duration-150 hover:text-ink-1"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <p className="mt-6 px-1 text-xs text-ink-3">
          This site sets no cookies and runs no analytics. The mark’s lettering is Knewave by Tyler
          Finck, under the SIL Open Font License.
        </p>
      </div>
    </footer>
  );
}
