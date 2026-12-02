import { cva } from "class-variance-authority";

export const toggleVariants = cva(
  "group/toggle relative inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap text-ink-2 transition duration-150 ease-out outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:not-disabled:scale-97 disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:not-disabled:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        default:
          "bg-transparent hover:bg-well aria-pressed:bg-well-hover aria-pressed:text-foreground",
        outline:
          "border border-line bg-transparent hover:bg-well aria-pressed:border-primary-line aria-pressed:bg-primary-soft aria-pressed:text-primary-ink",
        segmented:
          "flex-1 aria-pressed:bg-raised aria-pressed:text-foreground aria-pressed:shadow-raised",
        pill: "rounded-full border border-line bg-transparent hover:bg-well aria-pressed:border-primary-line aria-pressed:bg-primary-soft aria-pressed:text-primary-ink",
      },
      size: {
        default: "h-7.5 min-w-7.5 px-2.5 text-sm",
        sm: "h-6.5 min-w-6.5 px-2 text-xs",
        xs: "h-6 min-w-6 px-2 text-2xs [&_svg:not([class*='size-'])]:size-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);
