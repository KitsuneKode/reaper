import { Logo } from "@/components/logo";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="wrap flex min-h-dvh flex-col items-start justify-center gap-6 py-24">
      <Logo />
      <h1 className="text-title font-medium text-balance">This page isn’t here</h1>
      <p className="measure text-lg/7 text-ink-2">
        The link may be old, or the address has a typo. Everything about Reaper is on the home page.
      </p>
      <ButtonLink href="/" size="lg">
        Go to the home page
      </ButtonLink>
    </main>
  );
}
