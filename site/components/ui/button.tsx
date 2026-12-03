import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const keyVariants = cva(
  "key inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        solid: "key-solid",
        soft: "key-soft",
        line: "key-line",
        accent: "key-accent",
      },
      size: {
        sm: "h-8 rounded-lg px-3 text-sm",
        md: "h-9 rounded-lg px-4 text-sm",
        lg: "h-11 rounded-lg px-5 text-base",
      },
    },
    defaultVariants: { variant: "solid", size: "md" },
  },
);

type KeyProps = VariantProps<typeof keyVariants>;

export function Button({
  className,
  variant,
  size,
  children,
  ...props
}: Omit<ComponentProps<"button">, "type"> & KeyProps) {
  return (
    <button {...props} type="button" className={cn(keyVariants({ variant, size }), className)}>
      {children}
    </button>
  );
}

export function ButtonLink({
  className,
  variant,
  size,
  children,
  ...props
}: ComponentProps<"a"> & KeyProps) {
  return (
    <a {...props} className={cn(keyVariants({ variant, size }), className)}>
      {children}
    </a>
  );
}
