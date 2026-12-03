import { Tabs as TabsPrimitive } from "@animate-ui/react/primitives/base-ui/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { AnimatePresence, m } from "motion/react";
import { type PointerEvent, useState } from "react";
import { DURATION_S, SPRING_SNAPPY } from "@/lib/motionTokens";
import { cn } from "@/lib/utils";

const HOVER_MOVE = { ...SPRING_SNAPPY, opacity: { duration: DURATION_S.fast } };
const HOVER_OUT = { duration: DURATION_S.fast };

function Tabs({ className, orientation = "horizontal", ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn("group/tabs flex gap-2 data-horizontal:flex-col", className)}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  "group/tabs-list relative inline-flex w-fit items-center justify-center text-ink-2 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col",
  {
    variants: {
      variant: {
        default: "rounded-lg bg-well p-0.5",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

/**
 * On a mouse, one neutral well slides between the inactive tabs under the pointer (the
 * snappy spring) and fades out in 120 ms when the pointer leaves or rests on the
 * selected tab. Keyboard focus shows only its ring, immediately.
 */
function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  const [hover, setHover] = useState<{ x: number; w: number } | null>(null);
  const track = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !(e.target instanceof Element)) return;
    const tab = e.target.closest<HTMLElement>('[data-slot="tabs-trigger"]');
    if (!tab || tab.hasAttribute("data-active") || tab.hasAttribute("data-disabled")) {
      setHover(null);
      return;
    }
    setHover((cur) =>
      cur?.x === tab.offsetLeft && cur.w === tab.offsetWidth
        ? cur
        : { x: tab.offsetLeft, w: tab.offsetWidth },
    );
  };
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      onPointerMove={variant === "default" ? track : undefined}
      onPointerLeave={() => setHover(null)}
      onPointerDown={() => setHover(null)}
      {...props}
    >
      <AnimatePresence>
        {hover && (
          <m.span
            data-slot="tabs-hover"
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-md bg-well-hover"
            style={{ width: hover.w }}
            initial={{ opacity: 0, x: hover.x }}
            animate={{ opacity: 1, x: hover.x, transition: HOVER_MOVE }}
            exit={{ opacity: 0, transition: HOVER_OUT }}
          />
        )}
      </AnimatePresence>
      {children}
    </TabsPrimitive.List>
  );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-6.5 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap text-ink-2 transition duration-150 ease-out outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        "group-data-[variant=default]/tabs-list:data-active:bg-raised group-data-[variant=default]/tabs-list:data-active:shadow-key-soft data-active:text-foreground",
        "group-data-[variant=line]/tabs-list:data-active:text-primary-ink",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 outline-none", className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
