import { type CSSProperties, type ReactNode, useId } from "react";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { Hint } from "./hint";

export function SwitchRow({
  label,
  checked,
  onChange,
  hint,
  disabled,
  icon,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  hint?: string;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="row">
      <span className="flex min-w-0 items-center gap-2">
        {icon}
        <span className="min-w-0">
          <span className="block truncate">{label}</span>
          {hint && <span className="block text-2xs text-ink-3">{hint}</span>}
        </span>
      </span>
      <Switch
        checked={checked}
        onCheckedChange={(next) => onChange(next)}
        aria-label={label}
        disabled={disabled}
      />
    </div>
  );
}

export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
}) {
  const id = useId();
  const pct = ((value - min) / Math.max(1e-9, max - min)) * 100;
  return (
    <div className="sfield" aria-disabled={disabled || undefined}>
      <div className="sfield-top">
        <label htmlFor={id} className="sfield-label">
          {label}
        </label>
        <span className="sfield-value">{format ? format(value) : value}</span>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties}
      />
    </div>
  );
}

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section" aria-label={title}>
      <div className="section-title">
        <h3 className="section-heading">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export interface ChoiceOption<T extends string | number> {
  value: T;
  label: ReactNode;
  hint?: string;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string | number>({
  label,
  value,
  options,
  onChange,
  size = "sm",
  full,
  variant = "segmented",
  className,
  disabled,
}: {
  label: string;
  value: T | null;
  options: readonly ChoiceOption<T>[];
  onChange: (v: T) => void;
  size?: "sm" | "xs" | "default";
  full?: boolean;
  variant?: "segmented" | "pill";
  className?: string;
  disabled?: boolean;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      variant={variant}
      size={size}
      disabled={disabled}
      className={cn(full && "w-full", className)}
      value={value === null ? [] : [String(value)]}
      onValueChange={(next) => {
        const picked = options.find((o) => String(o.value) === next[0]);
        if (picked) onChange(picked.value);
      }}
    >
      {options.map((o) => {
        const item = (
          <ToggleGroupItem key={String(o.value)} value={String(o.value)} aria-label={o.ariaLabel}>
            {o.label}
          </ToggleGroupItem>
        );
        return o.hint ? (
          <Hint key={String(o.value)} label={o.hint}>
            {item}
          </Hint>
        ) : (
          item
        );
      })}
    </ToggleGroup>
  );
}
