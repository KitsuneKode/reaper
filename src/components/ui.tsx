import { m } from "motion/react";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { SPRING_SNAPPY } from "../lib/motionTokens";
import { BrandMark } from "./Brand";

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}

export function SwitchRow({
  label,
  checked,
  onChange,
  hint,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="row">
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {hint && <span className="block text-[11px] ink-3">{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const id = useId();
  const pct = ((value - min) / Math.max(1e-9, max - min)) * 100;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="row" style={{ minHeight: 18 }}>
        <label htmlFor={id}>{label}</label>
        <span className="row-value">{format ? format(value) : value}</span>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties}
      />
    </div>
  );
}

export interface SegOption<T extends string | number> {
  value: T;
  label: ReactNode;
  title?: string;
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  full,
  size = "md",
}: {
  value: T;
  options: SegOption<T>[];
  onChange: (v: T) => void;
  label: string;
  full?: boolean;
  size?: "md" | "sm";
}) {
  const layoutId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key !== "ArrowRight" &&
      e.key !== "ArrowLeft" &&
      e.key !== "ArrowDown" &&
      e.key !== "ArrowUp"
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    const idx = options.findIndex((o) => o.value === value);
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const next = (idx + dir + options.length) % options.length;
    const item = options[next];
    if (!item) return;
    onChange(item.value);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      tabIndex={0}
      aria-label={label}
      className={`seg ${full ? "seg-full" : ""}`}
      onKeyDown={onKey}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            title={o.title}
            className="seg-item"
            style={size === "sm" ? { padding: "0 7px", fontSize: 11.5 } : undefined}
            onClick={() => onChange(o.value)}
          >
            {active && (
              <m.span layoutId={layoutId} className="seg-indicator" transition={SPRING_SNAPPY} />
            )}
            <span className="seg-label">{o.label}</span>
          </button>
        );
      })}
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

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`spinner ${className}`} aria-hidden="true" />;
}

export function Mark({ size = 22 }: { size?: number }) {
  return <BrandMark size={size} />;
}

export function ValueBadge({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: "default" | "accent" | "muted";
  className?: string;
}) {
  return (
    <span className={`vbadge ${tone === "default" ? "" : `is-${tone}`} ${className}`}>
      {children}
    </span>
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

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
