import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Section({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("py-20 md:py-28", className)}>
      <div className="wrap">{children}</div>
    </section>
  );
}

export function SectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={`${id}-title`} className="text-title font-medium text-balance text-ink-1">
      {children}
    </h2>
  );
}

export function Lede({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("measure text-lg/7 text-pretty text-ink-2", className)}>{children}</p>;
}

export function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-sm bg-well px-1.5 py-0.5 font-mono text-code text-ink-1">
      {children}
    </code>
  );
}
