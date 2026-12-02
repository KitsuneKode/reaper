import * as React from "react";
import { Toggle as TogglePrimitive } from "@animate-ui/react/primitives/base-ui/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@animate-ui/react/primitives/base-ui/toggle-group";
import { type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

import { toggleVariants } from "@/components/ui/toggle-variants";

type ToggleVariant = VariantProps<typeof toggleVariants>;

const ToggleGroupContext = React.createContext<ToggleVariant>({
  size: "default",
  variant: "default",
});

function ToggleGroup({
  className,
  variant,
  size,
  orientation = "horizontal",
  children,
  ...props
}: ToggleGroupPrimitive.Props &
  ToggleVariant & {
    orientation?: "horizontal" | "vertical";
  }) {
  const context = React.useMemo(() => ({ variant, size }), [variant, size]);
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      orientation={orientation}
      className={cn(
        "group/toggle-group flex w-fit flex-row items-center gap-1 data-vertical:flex-col data-vertical:items-stretch",
        variant === "segmented" && "gap-0 rounded-lg bg-well p-0.5",
        variant === "pill" && "flex-wrap gap-1.5",
        className,
      )}
      {...props}
    >
      <ToggleGroupContext.Provider value={context}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  );
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & ToggleVariant) {
  const context = React.useContext(ToggleGroupContext);

  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      className={cn(
        "shrink-0 focus-visible:z-10",
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        className,
      )}
      {...props}
    >
      {children}
    </TogglePrimitive>
  );
}

export { ToggleGroup, ToggleGroupItem };
