import { cn } from "@/lib/utils";

/**
 * Placeholder wordmark. The final logo comes from the brand worktree
 * (brand/logo-wordmark.svg); replacing the body of this component is the only
 * change needed to adopt it everywhere on the site.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center text-lg font-medium tracking-tight", className)}>
      Reaper
    </span>
  );
}
